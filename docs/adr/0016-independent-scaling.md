---
status: accepted
---
# Scale application releases independently of shared infrastructure

P0 supports fixed replica counts and optional CPU-based Kubernetes Horizontal Pod Autoscaling on existing nodes. Scale the application independently of the proxy, cache and object storage so demand for one component does not resize every dependency. Defer custom scaling metrics and automatic machine provisioning.

## Capacity planning

Provide benchmark-informed resource presets with explicit overrides and configurable topology spread across eligible hosts. Before deployment, show capacity across active, retained and incoming releases, including rollout overlap. Warn about insufficient placement capacity and shared-service bottlenecks. Apply the [deployment safeguards](0017-deployment-safety.md) when a shortfall is established.
