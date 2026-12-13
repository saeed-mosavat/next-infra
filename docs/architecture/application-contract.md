# Next.js application contract for P0

Planning draft. Maintain a reference Dockerfile alongside tested fixtures. Teams using their own Dockerfile can follow the same contract. The reference image and compatibility suite have not yet been built.

## Application and image checklist

- Build the supported Next.js and Node.js versions once per release. Publish one immutable OCI image and use its digest across replicas. Never run the build at startup.
- Run a production Node.js server. The reference uses standalone output. Include runtime dependencies, traced workspace files and cache handlers. Include public files and static chunks or publish them to a verified asset origin.
- Supply matching release, deployment and build identifiers in the release manifest. Validate routing against the generated build. Keep Server Action encryption consistent within the release and protect images containing key material.
- Configure the singular handler for shared incremental caching. Configure the plural handlers for supported Cache Components features. Enable custom image caching only for qualified shared image profiles. Preserve existing application configuration.
- Supply server credentials through protected references. Resolve public build values before building. Keep runtime settings separate.
- Run as a non-root user, listen on the configured interface and port, expose a safe readiness target and handle termination within the configured grace period. Provide explicit writable paths where required.

## Suggested validation schedule

| When | Checks |
|---|---|
| Toolkit CI and framework upgrades | Build the reference Dockerfile and exercise router fixtures, cache reuse, invalidation, old tabs and rollback. |
| Application onboarding or integration changes | Run focused staging tests for the capabilities the team uses. Repeat when the Dockerfile, framework, handlers or routing configuration changes. |
| Every deployment or rollback | Follow [ADR 0017](../adr/0017-deployment-safety.md). Validate configuration, capacity, image digest and assets. Start the intended release and check readiness and smoke routes before activation. |

Use the incoming release for routine checks. An HTTP success alone does not establish distributed caching or browser continuity. Record preflight, image pull, startup, readiness and smoke durations separately. Compare warm and cold runs before publishing timing claims.
