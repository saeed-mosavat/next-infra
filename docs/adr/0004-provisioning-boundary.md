---
status: accepted
---
# Separate infrastructure provisioning from application releases

Teams can choose independently for each supported component whether to connect an existing service or have the toolkit provision it. Deliver deployment to existing Kubernetes clusters before provisioning fresh Linux servers. Keep provisioning separate so routine application releases and rollbacks cannot inadvertently replace shared infrastructure.

## Ownership and uninstall

In P0, support provisioning, connecting and detaching supported dependencies. Detachment requires explicit confirmation, preserves the service and its data, and provides reconnection instructions using credential references. Treat the detached service as external. Defer taking management responsibility for pre-existing services.

Default uninstall removes application workloads, application routing and application-specific jobs. Preserve deployment configuration, persistent volumes, history, rollback artifacts, credentials and provisioned infrastructure. Keep destruction separate and require a preview, explicit authorization and checks for ownership, shared dependencies and live references. Never destroy external services.

## Infrastructure upgrades

Upgrading the toolkit or deploying an application must never implicitly upgrade infrastructure. If a dependency is incompatible, stop with an actionable diagnostic. Operators select toolkit-managed components for a separate upgrade and retain full control over external services.

Before changes, check compatibility and backup prerequisites, preview expected changes and disruption, and require explicit authorization. Verify health after each step and provide recovery instructions for failures. Qualify this workflow before [version 1.0](0028-toolkit-distribution.md).
