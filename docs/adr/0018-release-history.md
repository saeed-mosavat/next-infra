---
status: accepted
---
# Preserve release history and restore retired releases

Keep deployment metadata in the orchestrator and immutable release manifests in object storage or another configured persistent backend so history survives cache loss and replacement of the CLI host. P0 supports operator-triggered rollback to eligible retained and retired releases. Retain rollback artifacts for the last ten releases for up to 30 days by default, with configurable limits independent of live routing and asset serving.

## Operator workflow

List release identity, source revision, image digest, configuration references, deployment time, status and rollback eligibility. Explain missing prerequisites without displaying secrets. Record a rollback as a deployment event and preserve the original release identity.

Validate dependencies and restore serving capacity for a retained target. For a retired target, recreate replicas from the recorded digest and restore and verify matching assets even after public retention expires. Require operator confirmation or explicit `--yes` for authorized noninteractive use. Confirmation cannot bypass [deployment safeguards](0017-deployment-safety.md) or reverse database migrations.

## Revocation takes precedence over retention

Operators can revoke an unsafe release immediately, even within a retention window. Remove routing eligibility, deny activation and rollback including with `--yes`, and preserve the decision in the audit history. Ordinary retirement still permits eligible rollback. Apply the [application secret boundary](0020-configuration-and-secrets.md#application-rollback) on every restore.

Revocation permanently bars that release identity. A later reassessment requires a new release through the normal deployment workflow. An inactive release needs no replacement.

For an active release, require an explicit choice. Either validate an operator-selected replacement under [ADR 0017](0017-deployment-safety.md) and coordinate the switch with revocation, or explicitly stop serving immediately without a replacement. If replacement validation fails, leave routing unchanged and report that revocation did not complete. Never select a fallback automatically.
