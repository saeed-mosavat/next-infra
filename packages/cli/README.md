# Local deployment workflow

Use Node.js 26, the repository's pinned pnpm version, Docker Engine through a local socket, and Docker Compose. From the repository root, install the CLI dependencies with `pnpm --filter @next-infra/cli-local-fixture install --frozen-lockfile`. Run the following in a Git working directory for the application. Set `NEXT_INFRA_CLI` to the absolute path to this package's `cli.mjs`.

```sh
node "$NEXT_INFRA_CLI" init
node "$NEXT_INFRA_CLI" config show --environment local
node "$NEXT_INFRA_CLI" plan --environment local --out plan.json --json
node "$NEXT_INFRA_CLI" deploy --environment local --yes --json
node "$NEXT_INFRA_CLI" doctor --environment local
node "$NEXT_INFRA_CLI" status --environment local
node "$NEXT_INFRA_CLI" releases --environment local
```

For unattended setup use `init --app sample --image "$APP_IMAGE" --profile local-volumes --port 3000`. Supply a locally loaded immutable image ID or repository digest. The image must serve HTTP on port 3000 and have Node.js available for the readiness check. Preload the managed Valkey image from the digest in [compose.mjs](compose.mjs). Use `--config` to select a different base file. An example equivalent base file is below.

```yaml
schemaVersion: 1
app: sample
image: sha256:0000000000000000000000000000000000000000000000000000000000000000
storage:
  profile: local-volumes
variables:
  API_TOKEN: ${PRIVATE_APP_TOKEN}
```

Replace the example digest with your image's digest. Put environment overrides in `next-infra/<environment>.yaml` beside the base file. Maps merge recursively, and scalars and lists replace their prior values. Resolve private inputs after merging. Process environment values take precedence over Git-ignored `.env.<environment>` and `.env` files, in that order. The preview records the configuration and input sources. Plans and diagnostics carry opaque variable references and exclude resolved values. Docker access remains privileged and can expose container environment values.

The `local-volumes` profile uses Valkey and separate Docker named volumes for assets and history. The `s3` profile selects hybrid runtime storage and S3 assets and history. Override a role using `storage.overrides.runtime`, `storage.overrides.assets` or `storage.overrides.history` with its `backend`. For setup with role overrides, pass an optional YAML file containing the role mappings to `init --overrides FILE`. Supply distinct S3 credential references with `endpoint`, `bucket` and `credential` for every S3 role. The local adapter validates and previews S3 settings. Compose apply currently accepts Valkey and volumes.

The first deployment creates a project scoped to the application and environment. The readiness check must pass before the command reports success. Reapplying an equivalent healthy release preserves existing containers, volumes and the Valkey credential. The CLI keeps the generated credential in private project state under `XDG_STATE_HOME` or `~/.local/state`. Keep that state available for retry. A changed deployment configuration or image requires a separate local environment. A project lock remains after an uncatchable process interruption. Before clearing its empty `lock` directory, verify the CLI and its Docker operation have both stopped.

Local diagnostics expose the currently installed release. Cache and capacity measurements are marked unavailable. Kubernetes Secret integration and permissions belong to #27, reviewed-plan application to #28, and rotation and shared lifecycle to #30.

## Automation

Output follows the [v1 CLI JSON schema](output-v1.schema.json) with success on stdout and error details on stderr. A saved plan is created atomically and an existing path is refused.

| Exit | Meaning |
| --- | --- |
| 0 | Success |
| 1 | Unexpected failure |
| 2 | Invalid arguments |
| 3 | Invalid configuration or missing required private input |
| 4 | Prerequisite unavailable |
| 5 | Deployment or ownership conflict, unsupported backend, or incomplete deployment |
| 6 | Approval required |
| 7 | Output unavailable |

Run the tests below from the repository root. The Compose test creates and removes a disposable project and uses the pinned Node and Valkey images. It compares interactive and handwritten plans, confirms denied and invalid deployments leave the target empty, and verifies that a repeated unattended deployment keeps the same healthy container. The configuration tests cover independent role overrides, input precedence, and redaction.

```sh
pnpm --filter @next-infra/cli-local-fixture test
NEXT_INFRA_TEST_DOCKER=1 pnpm --filter @next-infra/cli-local-fixture test
```
