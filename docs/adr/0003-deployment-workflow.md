---
status: accepted
---
# Use one deployment configuration for interactive setup and automation

Teams can write declarative YAML directly or use an optional CLI to discover infrastructure and generate it. Both paths use the same validation, planning and deployment logic so CI can reproduce an interactive setup without repeating the interview. Default to keeping configuration in the application repository and support a separate infrastructure repository for teams with independent ownership.
