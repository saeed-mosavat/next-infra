---
status: accepted
---
# Maintain next-infra as a public TypeScript monorepo

Keep packages, example applications, deployment assets and compatibility tests together so a framework upgrade can change all affected parts in one review. Use pnpm workspaces for TypeScript packages and examples, keep the workspace root private to prevent accidental npm publication and allow individual packages to be installed independently.
