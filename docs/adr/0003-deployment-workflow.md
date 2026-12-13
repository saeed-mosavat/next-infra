---
status: accepted
---
# Use one deployment configuration for interactive setup and automation

Teams can write declarative YAML directly or use an optional CLI to discover infrastructure and generate it. Both paths use the same validation, planning and deployment logic so CI can reproduce an interactive setup without repeating the interview. Default to keeping configuration in the application repository and support a separate infrastructure repository for teams with independent ownership.

## Deployment authority

Recommend CI/CD for production changes. Teams can require CI-only deployment per environment or explicitly authorize direct deployments and emergency recovery. In CI-only environments, reserve deployment and rollback permissions for the designated pipeline identity. Enforce this through infrastructure access controls. A local configuration flag or CI environment variable cannot prove the caller's identity.

Keep local setup, Compose, validation and testing available. Allow previews and diagnostics within the caller's read permissions. Pipelines can overlap or stop mid-deployment, so apply [ADR 0017](0017-deployment-safety.md) even in CI-only environments.

## Applications and environments

Keep a single-file setup for one application. When several applications share services, manage the shared infrastructure in a separate configuration and reference it from each application. Each application keeps its own configuration, pipeline, permissions, release history and rollback lifecycle. Deploying one application must leave the others and shared dependencies intact.

P0 supports operator-chosen environment names within validated platform constraints, isolated namespaces, environment overrides and safe teardown. A team can use its own CI to create a temporary environment. Defer automated preview environment management, including pull request creation and cleanup triggers, to P2.

## CI integration

Keep the CLI workflow portable. P0 provides a GitHub Actions reference workflow, a GitLab CI example and generic shell instructions for Jenkins and other runners. In P1 qualify one fully self-hosted open-source pipeline, evaluating Forgejo Actions as a candidate. Defer dedicated plugins and marketplace integrations until demand justifies maintenance.

Support both [saved plans](0032-saved-plans.md) and unattended deployment. Use the same [Kubernetes permission profiles](0030-kubernetes-access.md) in both paths.
