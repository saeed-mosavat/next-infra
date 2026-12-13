---
status: accepted
---
# Keep deployment state independent of CI runners

A replacement runner needs to recover interrupted work without a separate management database. Keep desired configuration in Git and current deployment state in standard Kubernetes resources, starting with ConfigMaps for compact non-sensitive metadata. Coordinate changes with a Lease and conditional writes under the [deployment safeguards](../architecture/delivery.md#operating-defaults). Compose uses a persistent project-scoped volume and lock.

Keep release history and artifacts in [persistent release storage](0025-release-storage.md). Derive HAProxy maps from deployment state and verify actual traffic separately. Runtime cache loss must leave deployment state intact.

## Drift

Compare desired settings, previously applied settings and observed state. Preview conflicting changes to toolkit-managed fields and require explicit resolution, including in unattended CI. Leave external resources and fields owned by other controllers alone. Ignore generated fields and expected changes such as replica counts managed by autoscaling.
