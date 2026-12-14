# Independent installation and candidate checks

This fixture installs a private tarball of the existing local-proof handler into a clean npm application outside the pnpm workspace. The same application source runs with `next.config.mjs` and `next.config.ts`. The only integration is the standalone Next.js configuration.

From the repository root, use a local Docker Engine with Buildx and an empty evidence directory. The build downloads registry images and dependencies. npm audit and Trivy fetch advisory data. No registry credentials are needed.

```sh
evidence=$(mktemp -d)
node --test scripts/qualification/*.test.mjs
sh scripts/qualification/candidate.sh "$evidence"
node scripts/qualification/integrity.mjs "$evidence/integrity.json" 0.0.0-qualification.0
```

The stable checks use Next.js 16.5.1, Node.js 26.15.0, and a single Valkey 9.2.2 primary. This is experimental coverage for a classic App Router fetch on two Linux containers. The test checks a cold origin read at replica A, reuse at B, and tag expiry initiated at B. Both replicas use the refreshed value after exactly one additional origin read. Both configurations passed the production build, standalone tracing and this exercise on 14 December 2026. Cache Components, Kubernetes, HA, Helm OCI and real application upgrades have separate qualification work.

The candidate job uses a frozen workspace install, TypeScript checks, a checksum regression test and both production builds. The external package lock pins dependencies. The build updates only the private tarball's integrity field in a copy of that lock. The jobs collect npm SPDX and license inventories, the package's bundled license and notices, advisory scans, asset checksums, and BuildKit metadata. Registry and transfer tools are pinned independently. The registry exists only on the private Docker network used for qualification. The job compares the manifest digest from the transfer with independently read registry bytes, then imports the image by digest and verifies its static asset checksums.

The default command, manually dispatched runs and release tags enforce strict promotion. High or critical npm or image findings block promotion after the integrity and scan evidence is written. Ordinary PR and main-branch runs use `QUALIFICATION_MODE=regression`. They report the same findings and a blocked promotion verdict in `scan-summary.json`. Both modes fail on scan infrastructure errors, missing evidence, checksum or version mismatches, and failed fixture tests.

The advisory weekly canary resolves one exact Next.js version at the start of the run and uses it for the standalone fixture build. The workflow retains that version, the resolved npm lockfile, the runtime pin, and BuildKit metadata as an artifact, including evidence collected before a failure. Stable support and upgrades follow [ADR 0035](../../docs/adr/0035-version-support.md). Apply dependency changes through a rebuilt candidate and repeat the same checks. Publish migrations for breaking contract changes. Upstream end of life ends qualification, and unsafe versions can be withdrawn sooner. [ADR 0028](../../docs/adr/0028-toolkit-distribution.md) requires independent approval for publication. The release gate in [#8](https://github.com/saeed-mosavat/next-infra/issues/8) repeats integrity and version checks for the real npm, Helm OCI and image set.

On the local run, npm audit reported zero advisories for both builds. Registry import by digest preserved all nine checked static files. The Trivy scan produced SPDX and vulnerability evidence and blocked qualification on high and critical findings in the pinned base image and its bundled tooling. The checksum test verified acceptance of correct bytes and rejection of changed bytes or versions.
