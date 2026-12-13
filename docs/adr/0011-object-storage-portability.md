---
status: accepted
---
# Share one S3 integration across independently configured storage roles

Prioritize low resource use on modest servers and keep provider-specific setup outside application code. Allow runtime payloads, immutable assets and release manifests to share one installation with separate buckets, credentials and lifecycles or use separate endpoints. A shared installation reduces operational cost but can fail across all three roles at once, so verify failure behavior for each role independently.

## Provider qualification

Test Garage first on the three-host lab. If it has material gaps, evaluate SeaweedFS against the same [qualification criteria](../architecture/object-storage.md). This changes the trial order in specification §5.1. Maintain one provisioning implementation in P0. Reference status requires passing compatibility, security, resource and failure tests.

Allow independently deployed open-source services under other licenses, including AGPL, subject to review of the exact distribution and any modifications. Original toolkit code remains Apache-2.0.

Support operator-managed S3 endpoints in P0. Validate connectivity, permissions and required operations without taking ownership of existing storage. Keep product-specific compatibility claims tied to tested versions and topologies.
