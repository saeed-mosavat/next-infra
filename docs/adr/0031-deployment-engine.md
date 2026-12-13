---
status: accepted
---
# Use standard Kubernetes APIs and established deployment tools

Keep configuration, validation and planning in TypeScript. Use a Kubernetes client library for inspection, release state and coordination, the Helm CLI for chart rendering and installation, and the Docker Compose CLI locally. Use Ansible for Linux configuration and evaluate OpenTofu for optional infrastructure creation. Provide a pinned, versioned [toolkit image](0028-toolkit-distribution.md) with the tools CI needs.

## Cluster targets

Use kind for local integration. P0 targets existing conformant Kubernetes clusters including K3s. P1 uses K3s as the primary self-hosted provisioning and HA reference. Discover storage classes, resource metrics, network policy support and ingress capabilities for the selected profile. Report unknown capabilities explicitly. Publish tested versions, topology and requirements before claiming compatibility. Qualify managed clusters and other distributions individually. Defer OpenShift qualification.

## Dependency charts

Choose per component. Prefer an upstream chart when it meets the licensing, maintenance, reproducibility, security, least privilege, version pinning, storage, topology, upgrade, backup, offline installation and resource requirements. Maintain project deployment assets when upstream alternatives fall short. Keep the operator configuration independent of the chart implementation.
