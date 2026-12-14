import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";

const directory = new URL(".", import.meta.url);

function command(file, ...args) {
  return execFileSync(file, args, { cwd: directory, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

const lab = (...args) => command("bash", "./lab", ...args);

function containers(run) {
  const filter = "label=com.docker.compose.project=next-infra-lab-" + run;
  return command("docker", "ps", "-aq", "--no-trunc", "--filter", filter).trim().split("\n").filter(Boolean).sort();
}

function networks(run) {
  const filter = "label=com.docker.compose.project=next-infra-lab-" + run;
  return command("docker", "network", "ls", "-q", "--filter", filter).trim();
}

test("a local run configures three Linux targets and scopes its fault and teardown", { timeout: 180_000 }, () => {
  const run = "scope-" + process.pid;
  const foreign = run + "-foreign";
  const directory = mkdtempSync(join(tmpdir(), "next-infra-inventory-"));
  try {
    const record = lab("up", run);
    const original = containers(run);
    const deadline = record.match(/teardown_deadline_epoch=(\d+)/)?.[1];
    assert.match(record, new RegExp("run=" + run + " expected_vps_cost=0"));
    assert.ok(Number(deadline) > Date.now() / 1000);
    assert.deepEqual([...record.matchAll(/^container=(\w+)$/gm)].map(match => match[1]).sort(), original);
    assert.match(record, new RegExp("network=" + networks(run)));
    assert.equal(original.length, 3);
    assert.match(lab("configure", run), /failed=0/);
    const repeat = lab("configure", run);
    assert.equal((repeat.match(/changed=0/g) ?? []).length, 3);
    lab("up", run);
    assert.deepEqual(containers(run), original);

    // This project shares the prefix without sharing ownership.
    lab("up", foreign);
    const other = containers(foreign);
    assert.equal(other.length, 3);
    assert.throws(() => lab("run", foreign, "true"), /fresh run ID/);
    assert.deepEqual(containers(foreign), other);
    assert.throws(() => lab("fault", run, other[0]), /target must be one of/);
    assert.match(lab("fault", run, "host2"), /stopped host2/);
    assert.equal(original.filter(id => command("docker", "inspect", "-f", "{{.State.Running}}", id).trim() === "false").length, 1);
    lab("up", run);
    assert.deepEqual(containers(run), original);
    assert.equal(original.filter(id => command("docker", "inspect", "-f", "{{.State.Running}}", id).trim() === "true").length, 3);

    const inventory = join(directory, "inventory.ini");
    writeFileSync(inventory, "[next_infra_lab]\n" +
      "owned ansible_connection=community.docker.docker ansible_python_interpreter=/usr/local/bin/python " +
      "ansible_host=" + other[0] + " next_infra_lab_run=" + foreign + "\n");
    assert.match(lab("configure", foreign, inventory), /failed=0/);
    writeFileSync(inventory, "[next_infra_lab]\nforeign ansible_connection=local\n");
    assert.throws(() => lab("configure", run, inventory), error => /Run ID must match/.test(error.stdout));

    lab("down", run);
    lab("down", run);
    assert.deepEqual(containers(run), []);
    assert.equal(networks(run), "");
    assert.deepEqual(containers(foreign), other);
  } finally {
    lab("down", run);
    lab("down", foreign);
    rmSync(directory, { recursive: true, force: true });
  }
});

test("TERM during a managed workload removes the run resources", { timeout: 180_000 }, async () => {
  const run = "signal-" + process.pid;
  const evidence = mkdtempSync(join(tmpdir(), "next-infra-signal-"));
  const marker = join(evidence, "started");
  const child = spawn("bash", ["./lab", "run", run, process.execPath, "-e",
    "process.on('SIGTERM', () => {}); " +
    "require('fs').writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000)", marker],
  { cwd: directory, stdio: ["ignore", "ignore", "inherit"] });
  const result = once(child, "exit");
  try {
    for (let attempt = 0; attempt < 400 && !existsSync(marker) && child.exitCode === null; attempt++) {
      await delay(200);
    }
    assert.ok(existsSync(marker), "workload started after lab was configured");
    assert.equal(containers(run).length, 3);
    const workloadPid = Number(readFileSync(marker, "utf8"));
    child.kill("SIGTERM");
    assert.deepEqual(await result, [143, null]);
    assert.throws(() => process.kill(workloadPid, 0), { code: "ESRCH" });
    assert.deepEqual(containers(run), []);
    assert.equal(networks(run), "");
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
    await result;
    lab("down", run);
    rmSync(evidence, { recursive: true, force: true });
  }
});


test("concurrent managed runs cannot both claim an ID", { timeout: 180_000 }, async () => {
  const run = "claim-" + process.pid;
  const start = () => {
    const child = spawn("bash", ["./lab", "run", run, "sleep", "40"],
      { cwd: directory, stdio: ["ignore", "ignore", "pipe"] });
    return { child, result: once(child, "exit") };
  };
  const contenders = [start(), start()];
  try {
    const rejected = await Promise.race([
      ...contenders.map(({ result }, index) => result.then(outcome => ({ index, outcome }))),
      delay(25_000, null, { ref: false }),
    ]);
    assert.ok(rejected, "one claim was refused while the other was live");
    assert.deepEqual(rejected.outcome, [1, null]);
    const winner = contenders[1 - rejected.index];
    for (let attempt = 0; attempt < 100 && containers(run).length !== 3; attempt++) {
      await delay(200);
    }
    assert.equal(containers(run).length, 3);
    winner.child.kill("SIGTERM");
    assert.deepEqual(await winner.result, [143, null]);
    assert.deepEqual(containers(run), []);
  } finally {
    for (const { child, result } of contenders) {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
      await result;
    }
    lab("down", run);
  }
});
