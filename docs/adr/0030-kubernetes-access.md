---
status: accepted
---
# Reuse Kubernetes identities and separate operating permissions

Teams supply a selected kubeconfig context, an in-cluster ServiceAccount or an existing Kubernetes authentication integration such as OIDC. Prefer short-lived credentials where available. Keep cluster credentials outside deployment YAML. Use `doctor` to explain missing permissions without exposing credentials. This preserves the team's existing identity and access policies.

## P0 permission profiles

Publish reference Kubernetes RBAC configurations and document required capabilities by operation. Small installations may combine profiles on one identity. Keep their grants separable so a routine deployment does not require infrastructure administration.

| Profile | Scope |
|---|---|
| Inspector | Read scoped health, configuration and release history and preview changes without writes. |
| Deployer | Deploy, activate, roll back and scale authorized applications. |
| Infrastructure administrator | Provision, upgrade and explicitly remove managed infrastructure within the [ownership rules](0004-provisioning-boundary.md). |
| Maintenance | Run scheduled cleanup against eligible resources within its assigned scope. |

Enforce [CI-only policies](0003-deployment-workflow.md#deployment-authority) through the permissions granted to each identity. A successful preview never grants apply privileges.
