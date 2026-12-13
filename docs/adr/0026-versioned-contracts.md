---
status: accepted
---
# Version public contracts and preserve rollback compatibility

Teams upgrade the CLI, chart and handlers independently while earlier releases remain eligible for rollback. Version deployment YAML and Helm values, provide documented migrations and test chart upgrades. Keep release manifests readable throughout the supported rollback window. Treat unknown runtime cache envelopes as observable safe misses.

Use semantic versioning for the CLI and publish a tested Next.js compatibility matrix for handlers. Before 1.0 document breaking changes and migration steps. From 1.0 require a major version change for incompatible public contracts.

## Explicit configuration migration

Routine deployment leaves source-controlled configuration unchanged. Provide an explicit CLI migration with schema detection, a human-readable preview, validation and noninteractive operation. Flag choices that need operator input, preserve comments where practical and leave the original intact on failure.

In P1, offer optional agent skills to guide upgrades, explain the preview and run the same CLI checks. Keep the migration rules in the CLI so operators and CI can reproduce the result without an agent.

## CLI automation from P0

Every command provides human-readable output by default and versioned JSON on request. Publish stable error and exit codes, structured plans and diagnostics, and noninteractive equivalents for interactive workflows. Redact sensitive values in all formats and preserve authorization and confirmation requirements.

Keep the CLI and its tested operator guides authoritative. P1 skills can guide setup, configuration, diagnosis, migration, deployment and rollback using these same interfaces. They must respect CI-only environments and keep secrets out of model context. No workflow requires an AI provider.
