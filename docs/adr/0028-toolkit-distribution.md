---
status: accepted
---
# Publish independently installable artifacts under one toolkit version

Distribute the CLI and runtime packages through npm, and the Helm chart and toolkit images through OCI registries. Keep reference applications on GitHub and publish operator guides on the documentation site. Allow CI to pin the CLI as a development dependency. Offer independently installable agent skills in P1. Revisit standalone binaries only if demand justifies them.

## Version policy

Initially give the CLI, runtime packages, chart and toolkit images the same version. A single tested combination simplifies adoption and support, even if unchanged packages receive version bumps. Pin third-party infrastructure independently. Publish evidence for any supported mixed-version combinations under [ADR 0026](0026-versioned-contracts.md). The toolkit version is independent of each application's release identity.

## Publication milestones

Keep framework experiments unpublished. Optional early tester builds use 0.x prereleases. P0 ships as 0.x for evaluation without production HA claims. Reserve 1.0.0 for P1 after all mandatory production checks pass, including cache consistency within documented limits, Cache Components, multi-host recovery, security qualification, backup and restore, infrastructure upgrades, monitoring and verified operator guides. P2 expansion follows in 1.x or later.

Require independent adoption evidence and explicit release approval before publication. Package names and registry locations remain open.
