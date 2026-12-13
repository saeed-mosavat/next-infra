---
status: accepted
---
# Make toolkit state recoverable after cluster loss

The deployment record lives in the cluster, so losing the cluster can also lose the information needed to decide which releases may serve. P0 must keep toolkit-owned metadata exportable and document the storage layout. P1 provides commands to create and verify backups, preview restoration and restore. Reuse existing schedulers for periodic runs.

## Recovery boundary

Include deployment history, release manifests, retained assets, rollback artifacts, revocation records and configuration references. Preserve the [revocation rules](0018-release-history.md#revocation-takes-precedence-over-retention) during recovery. Rebuild disposable runtime caches from authoritative application data.

Operators recover configuration from Git, image contents from registry backups and secrets from their secret backend. Application teams own source and database recovery. Document how to coordinate Kubernetes control-plane recovery and external service backups with their owners. Rehearse restoration in isolation before production qualification.
