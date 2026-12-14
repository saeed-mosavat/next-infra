# Framework probes

This private workspace package implements the first framework comparison for [issue #2](https://github.com/saeed-mosavat/next-infra/issues/2). See the [observed results](../../docs/architecture/framework-probe-results.md) for what each trial establishes.

## Reproduce

Use Node.js 26.15.0, pnpm 12.4.2 and a Valkey 9.2.2 executable. Set `VALKEY_SERVER` to an absolute path if `valkey-server` is absent from PATH. Run the commands from the repository root in order. Builds and type generation share the fixture's `.next` directory.

```sh
node --version
pnpm --version
"${VALKEY_SERVER:-valkey-server}" --version
pnpm install --frozen-lockfile
pnpm --filter @next-infra/framework-probes typecheck
pnpm --filter @next-infra/framework-probes test
pnpm --filter @next-infra/framework-probes probe --suite singular
pnpm --filter @next-infra/framework-probes probe --suite plural
pnpm --filter @next-infra/framework-probes probe --suite images
pnpm --filter @next-infra/framework-probes probe --suite releases
```

Set `--candidate native|official|forte|experimental` to run a single candidate. Set `--out /path/to/evidence` to override the default output directory, `examples/framework-probes/evidence/`. The runner creates its own loopback origin, Next.js standalone replicas, and Valkey process with persistence disabled. Each replica gets a separate physical copy of its build, including the files Next.js uses for local ISR. Each shared-cache run gets a fresh backend. For the two-build suite both release processes connect to the same backend.

JSON evidence includes the Git revision and fixture working-tree status, HTTP status, response hashes, render markers, origin counts, and handler arguments summarized by field name. Each trace array preserves event order within one replica. The backend port, request bodies, raw cache values and build encryption keys are excluded from the JSON. The fixture accepts data edits only through the in-process origin controller.

The [upstream files](handlers/upstream) retain their MIT license and original content. The local wrappers log method calls without modifying the upstream handlers. The official plural example is wired to both default and remote so the same implementation can be exercised independently through both public directives.

The production fixture serves a Pages ISR route, an App ISR page, a cached route handler, a dynamic App page with cached and no-store fetch variants, native images, and a Server Action. A separate Cache Components build includes Pages Router and exercises `'use cache'` and `'use cache: remote'`. The origin barrier pauses one render after reading revision 100. The Valkey relay can drop connections or hold a whole command so another replica can invalidate between publication and indexing. HTTP requests have a 2.2-second observation deadline. The JSON file retains timeouts as censored observations in the delayed-primary scenario.

## Cache Components (C06)

The plural suite builds the App and Pages Router fixture with Cache Components enabled. It tests HTTP reads against separate standalone replicas and records the handler results in `c06.checks`. For the shared candidate, it checks persisted tag timestamps independently of HTTP responses and compares Valkey command counters around the isolated private requests. Run the evidence collection first, then the production gate on the reference candidate.

```sh
pnpm --filter @next-infra/framework-probes probe --suite plural --out /tmp/next-infra-c06
pnpm --filter @next-infra/framework-probes probe --suite plural --candidate official --require-c06 --out /tmp/next-infra-c06-gate
```

The gate writes the JSON before exiting with status 1 when the selected candidate has a failed, unsupported or missing check. Native Next.js is the local control. The official handler remains experimental and currently fails the gate. See the [C06 results](../../docs/architecture/framework-probe-results.md#cache-components-qualification-c06).
