---
status: accepted
---
# Layer deployment settings and reference secrets

Support a single base YAML file with optional environment-specific overrides so teams can share defaults without duplicating complete configurations. Support explicit environment variable substitution, validate resolved settings before changes and fail early on missing required values. Show the effective configuration with secrets redacted and the source of each overridden setting.

## Secret ownership

Keep application settings and secrets under the team's existing management. P0 supports Git-ignored local environment files, process environment variables, Kubernetes Secrets and external secret systems through their Kubernetes integration. Use references for sensitive inputs. Keep plaintext credentials out of committed configuration, version-controlled manifests, deployment history, diagnostics and previews, including error paths.

Generate unique credentials for newly provisioned infrastructure using a cryptographically secure generator. Persist them in the appropriate secret backend and reuse them across repeat operations. Never replace existing credentials during routine deployment. Rotation requires an explicit operation. Leave external credentials under operator control.

Defer direct OpenBao and Vault clients and SOPS integration. Follow the [configuration defaults](../architecture/delivery.md#operating-defaults) for filenames and merge order.

## Application rollback

Record opaque application secret references with the release configuration. On rollback restore those references and resolve them against the team's current secret sources. Never archive, restore, interpret or rotate application secret values. A missing required reference blocks activation. Require readiness and smoke checks even when all references resolve.

Application teams own database compatibility, migrations and credential rotation. The toolkit manages credentials only for infrastructure it provisions. This avoids silently restoring obsolete credentials during rollback.
