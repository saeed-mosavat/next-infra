---
status: accepted
---
# Preserve release history and restore retired releases

Keep deployment metadata in the orchestrator and immutable release manifests in object storage or another configured persistent backend so history survives cache loss and replacement of the CLI host. P0 supports operator-triggered rollback to eligible retained and retired releases. Retain rollback artifacts for the last ten releases for up to 30 days by default, with configurable limits independent of live routing and asset serving.

## Operator workflow

List release identity, source revision, image digest, configuration references, deployment time, status and rollback eligibility. Explain missing prerequisites without displaying secrets. Record a rollback as a deployment event and preserve the original release identity.

Validate dependencies and restore serving capacity for a retained target. For a retired target, recreate replicas from the recorded digest and restore and verify matching assets even after public retention expires. Require operator confirmation or explicit `--yes` for authorized noninteractive use. Confirmation cannot bypass [deployment safeguards](0017-deployment-safety.md) or reverse database migrations.
