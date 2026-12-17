# Local cache proof

[Issue #3](https://github.com/saeed-mosavat/next-infra/issues/3) exercises configuration-only cache sharing with the pinned production Next.js fixture. The Compose stack uses one counted origin, one Valkey primary, one HAProxy instance, a native caching control and replicas A, B and C of the same standalone image. C joins after A and B have completed the seed and late writer schedules.

## Run with Docker Compose

From the repository root, start a disposable lab or run the full qualification in a fresh project.

```sh
examples/local-proof/run.sh up
examples/local-proof/run.sh test
examples/local-proof/run.sh down
```

`up` prints the loopback address for HAProxy. A receives ordinary requests. Set `X-Proof-Replica: b` or `X-Proof-Replica: native` to select the other fixture backend. The fixtures, counted origin and Valkey use an internal Compose network. The interactive command publishes only the gateway's HTTP port to loopback. Telemetry is disabled at build and runtime.

`test` builds the same artifacts, runs the compatibility suite with a clean Valkey namespace, joins C and removes the isolated test project and its fixture image tags. The test writes HTTP and Valkey observations before and after the join, diagnostics, a Compose log, image identity, restart counts and routine build/start measurements under `examples/local-proof/evidence/`. Set `LOCAL_PROOF_OUT` to use a different output directory. Review the [qualification results](../../docs/architecture/local-proof-results.md) for what the run establishes and which support gates remain open.

Use the explicit `PROBE_IMAGES=1` Docker build argument to evaluate the opt-in shared image handler. The main Compose qualification uses native image caching with either native or shared page/data caching. Run the independent three-mode image matrix with pinned Node.js 26.15.0, pnpm 12.4.2 and Valkey 9.2.2 on the host. The fixture shares its `.next` output directory with framework probes, so run host builds sequentially.

```sh
pnpm install --frozen-lockfile
VALKEY_SERVER=/absolute/path/to/valkey-server node examples/local-proof/check-images.mjs
```

Run the standalone hybrid variant with a base path, Pages locales, redirects, rewrites and HTTP 404/500 controls. Install the routing lab browser driver and pass `--browser` to include Pages and App prefetch, navigation and browser history. Set `CHROMIUM` to an existing Chrome or Chromium executable, or install the pinned Playwright browser as shown in the [routing lab](../local-routing/README.md).

```sh
npm --prefix examples/local-routing/browser ci
VALKEY_SERVER=/absolute/path/to/valkey-server node examples/local-proof/check-routing-variants.mjs --browser
```

The standalone fixture image and the [application contract](../../docs/architecture/application-contract.md) define the local build and readiness seams. The experimental cache adapter uses V8 serialization with a versioned envelope, a bounded payload and Valkey scripts that check authoritative tag history before replay. The adapter, test fault controls and replica-selection header are for this lab.

## Run the two-release cache and rollback proof

From the repository root, run the D03 cache scenario with Docker Compose.

```sh
examples/local-proof/check-release-lifecycle.sh
```

The lab starts two replicas of each standalone release and an unrelated environment on a private network. It switches active and retained routing through HAProxy, checks same-release reuse, invalidates the two release caches from each retained pool in turn, and verifies that the same image path returns the correct bytes after activation and rollback. A background worker processes retirement after a three-second lab grace interval. The test removes its first command container before the worker runs and starts a fresh container to verify cleanup and rollback.

The runner writes observations, image IDs, replica IDs and the Compose log to `examples/local-proof/evidence/`. Set `LOCAL_PROOF_OUT` to collect them elsewhere. See the [D03 results and limitations](../../docs/architecture/release-cache-results.md).

## Hybrid runtime cache trial

Run the pinned Garage, Valkey and Redis tests from the repository root. Read the observed scope and timings in the [C13 results](../../docs/architecture/hybrid-cache-results.md).

```sh
pnpm install --frozen-lockfile
node --test --test-concurrency=1 examples/local-proof/hybrid.test.mjs examples/local-proof/hybrid-http.test.mjs
```

For Valkey-only mode set `REDIS_URL` and leave `LOCAL_PROOF_S3_URL` unset. To enable hybrid mode, set `LOCAL_PROOF_S3_URL`, `LOCAL_PROOF_S3_BUCKET`, `LOCAL_PROOF_S3_ACCESS_KEY_ID` and `LOCAL_PROOF_S3_SECRET_ACCESS_KEY` on each replica using operator-supplied runtime cache credentials. Set `LOCAL_PROOF_S3_REGION` when the endpoint uses a region other than `garage`. Temporary credentials can supply `LOCAL_PROOF_S3_SESSION_TOKEN`. Use a trusted HTTPS endpoint outside the disposable lab. Use a distinct `LOCAL_PROOF_NAMESPACE` for each application and environment.

Use separate buckets and credentials for runtime cache, assets and manifests. The maintenance credential needs list and delete access to the runtime bucket only. With the target runtime settings and explicit namespace in the environment, run:

```sh
node examples/local-proof/collect-cache-objects.mjs
```

The command reports the number of unreferenced objects older than one hour that it deletes. Metadata must be reachable for cleanup. The Redis entry TTL and the upload lease are independent of this grace period.
