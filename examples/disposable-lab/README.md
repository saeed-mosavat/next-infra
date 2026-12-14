# Disposable test lab

Use this lab to rehearse startup, host configuration, a process failure, recovery, and teardown. It creates three Linux containers on one Docker daemon. Ansible can also configure hosts from an existing inventory.

## Prerequisites

Use Docker with Compose and a local Unix Docker endpoint, Bash, Node.js 22 or later for the test, and `ansible-core` 2.20.4. Install the Docker connection collection for the container path.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install ansible-core==2.20.4
ansible-galaxy collection install community.docker:==5.4.1
```

## Run locally

From the repository root, choose a fresh run ID. Use one controller shell per run ID. Startup records the run ID, owned container and network IDs, a zero VPS cost and a teardown deadline in Unix seconds. The default deadline is one hour from startup. Set `NEXT_INFRA_LAB_TEARDOWN_EPOCH` to carry your deadline across repeated startups. Save the startup output with the evidence and perform manual teardown by the recorded deadline.

```sh
lab=examples/disposable-lab/lab
"$lab" up replay-01
"$lab" configure replay-01
"$lab" fault replay-01 host2
"$lab" up replay-01
"$lab" configure replay-01
"$lab" down replay-01
```

`up` and `configure` can be repeated. `fault` accepts a single running `host1`, `host2`, or `host3` from the named project. `up` starts the stopped container again. Docker mutations require matching project and run labels. The project creates an internal bridge and publishes no ports.

For a bounded workload, use `lab run RUN COMMAND [ARGS...]` with a fresh run ID. The local reservation prevents two managed runs from sharing one ID. It creates and configures the lab, runs the command, and tears down the containers and network on completion, failure, INT, or TERM. The command can read `NEXT_INFRA_LAB_RUN`. For a controller crash or forced kill, retry `lab down RUN` from the same Docker context and pick a fresh ID for the next run. Check for leftovers with:

```sh
docker ps -a --filter label=io.next-infra.lab.run=replay-01
docker network ls --filter label=io.next-infra.lab.run=replay-01
```

## Use existing Linux hosts

Supply an operator-controlled Ansible inventory. Include only explicitly designated lab hosts. The operator account needs SSH access and Python on the targets. Keep SSH credentials out of the committed inventory.

```ini
[next_infra_lab]
host1 ansible_host=lab1.example.test next_infra_lab_run=replay-02
host2 ansible_host=lab2.example.test next_infra_lab_run=replay-02
host3 ansible_host=lab3.example.test next_infra_lab_run=replay-02
```

```sh
examples/disposable-lab/lab configure replay-02 /path/to/inventory.ini
```

The playbook checks each host's run designation before gathering facts and writes a private identity record under the operator's home directory. Cleanup of existing hosts stays with their operator. The Docker fault and teardown commands only operate on locally managed project resources.

## OpenTofu evaluation

OpenTofu can supply temporary VPS instances once a lab run has a selected provider, account, sizing, cost cap, and teardown deadline. Use provider outputs to render the existing-inventory format, with one state key per run. A locking backend can serialize state writes. Review a saved destroy plan and verify the provider's resource list after teardown, especially after an interrupted apply. The plan and state may contain sensitive values and need controlled storage. [OpenTofu plans](https://opentofu.org/docs/cli/commands/plan/) · [State locking](https://opentofu.org/docs/language/state/locking/) · [State storage](https://opentofu.org/docs/language/state/backends/)

The local fixture exercises the same inventory contract and ownership checks. Independent hosts, provider-side costs, and resilience budgets require a separately authorized milestone run.

## Reproduce the local evidence

```sh
node --test examples/disposable-lab/lab.test.mjs
```

Observed with Docker 29.8.1, Compose v5.5.1, Ansible Core 2.20.4, and community.docker 5.4.1 on macOS ARM64. Three Linux targets configured successfully. The second play had zero changes on each host. An external target was refused. Stopping one owned target left two running, and repeat startup restored the original container IDs. Repeated teardown removed only the selected run. Sending TERM during a workload that ignored that signal stopped the workload and removed all three containers and the internal bridge. Concurrent managed invocations with the same ID left one running lab and refused the other claim. These containers share a kernel and storage domain, so use independent Linux servers for HA qualification.
