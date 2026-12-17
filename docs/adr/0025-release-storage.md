---
status: accepted
---
# Choose persistent release storage independently of runtime caching

Teams using Valkey alone still need durable release manifests, assets and rollback artifacts. Support persistent volumes and S3-compatible storage through configuration, independently of runtime payload placement. Use Docker volumes locally and allow persistent volumes on Kubernetes. Keep the read-only HTTP asset origin separate from publication and private release history.

Document the availability limits of single-volume deployments. Qualify shared RWX asset serving separately in P1. Preserve the independent retention windows in [ADR 0018](0018-release-history.md) and storage roles in [ADR 0011](0011-object-storage-portability.md).

## Profiles and overrides

Offer named storage profiles so a team can choose defaults once. Allow separate overrides for runtime payloads, immutable assets and release records including rollback artifacts. A shared connection still requires the role boundaries in [ADR 0011](0011-object-storage-portability.md). The wizard should expose overrides on demand. Validate the effective settings through the same path for generated and handwritten configurations. Configuration v1 names the profiles `local-volumes` and `s3` under `storage.profile`. Set `storage.overrides.runtime`, `storage.overrides.assets` or `storage.overrides.history` to override a single role. See the [local deployment workflow](../../packages/cli/README.md) for role settings and reference resolution.
