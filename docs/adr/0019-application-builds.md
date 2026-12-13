---
status: accepted
---
# Build once and deploy a compatible OCI image

P0 provides a maintained reference Dockerfile and a documented [application contract](../architecture/application-contract.md) for teams using their own Dockerfiles or prebuilt OCI images. Build once per release locally or in an existing CI runner, then deploy the same immutable digest to every replica using an existing OCI registry. Keep the local demo usable without an external registry account.

## Validation and delivery scope

Run lightweight checks on every deployment and rollback. Exercise full compatibility scenarios in toolkit CI and targeted staging tests when integrations change. This keeps deployments practical while leaving application-specific compatibility testing with the team.

Target automated self-hosted registry provisioning and dedicated remote build infrastructure in P1. Defer automatic Dockerfile generation, universal project detection, automatic image repair and comprehensive automated inspection of arbitrary images.
