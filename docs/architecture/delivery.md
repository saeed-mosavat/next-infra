# Implementation baseline

These defaults guide implementation alongside the [ADRs](../adr/). The [original specification](../../nextjs-selfhosting-project-spec.md) remains the requirements baseline. Acceptance depends on [observed results](validation.md). No runtime combination is certified yet.

## Start with the unknowns

[Issue #2](https://github.com/saeed-mosavat/next-infra/issues/2) is the first implementation task. Pin supported patches, record production-build handler calls and capture real browser requests through two distinct releases. Use synthetic data. Report observed behavior, unsupported cases and reproducible failures before selecting libraries. Keep the four-way comparison in the [validation plan](validation.md#cache-handler-comparison).

| Stage | Required outcome |
|---|---|
| P0 functional | Pages, classic App and hybrid fixtures, local Compose and existing Kubernetes. Configuration-only shared caching, both storage modes, version-aware routing, manual rollback, deployment checks and diagnostics. Attempt Cache Components immediately after the local proof. |
| P1 production | Require Cache Components. Qualify Sentinel recovery, dedicated server provisioning, HA failover, optional monitoring, backups, certificate renewal and provider alternatives. Publish workload-specific benchmarks and runbooks. |
| Later | Revisit optional application helpers, custom scaling, alternate schedulers and automation only after measured need. |

## Distribution and production qualification

Follow [ADR 0028](../adr/0028-toolkit-distribution.md) for unified npm and OCI versions. P0 ships on the 0.x line with independent installation, isolated environments and exportable recovery metadata. Keep application releases independent of [infrastructure upgrades](../adr/0004-provisioning-boundary.md#infrastructure-upgrades).

Before 1.0.0, complete the [production checks](validation.md#toolkit-publication-and-recovery), including [backup and restore](../adr/0029-backup-and-restore.md). P2 adds automated preview environments. Teams can use their own pipelines earlier under the [environment policy](../adr/0003-deployment-workflow.md#applications-and-environments).

## Public documentation plan

Plan the landing page and searchable documentation site as P0 deliverables. The landing page should introduce the toolkit, explain who benefits from it, show a representative deployment and link directly to the quickstart, examples, compatibility status and source. Distinguish tested capabilities from planned features.

| Documentation section | Reader outcome |
|---|---|
| Introduction | Understand prerequisites, scope, supported routers and when to adopt individual components. |
| Getting started | Run the smallest local example, prove reuse across replicas, diagnose common failures and clean up. |
| Basic usage | Configure an environment, integrate an existing application, validate, deploy, inspect status and roll back. |
| Examples | Follow tested Pages, App and hybrid examples, then compare Valkey-only, hybrid storage and existing Kubernetes scenarios. |
| API reference | Look up shipped CLI commands, flags, exit codes, configuration fields, types, defaults, environment variables and exported integration APIs. Mark version and stability. |

Each feature owner updates relevant guides, examples and reference entries with the change. Verify examples against the matching release and link from errors to troubleshooting guidance. Expand the site in P1 with production, upgrade, backup and incident guides. [W11](validation.md#documentation-and-discoverability) defines the release check. Site tooling, visual design, hosting and publication remain undecided.

### Reusable operator workflows

From P0, give every shipped workflow a stable section link. Document prerequisites, permissions, inputs, a runnable example, expected results, side effects, confirmation points and recovery steps. Link to the matching CLI reference and versioned output schema. Include redacted examples of success and a representative failure with its error code and remedy. Keep examples executable in CI using synthetic inputs.

In P1, build optional agent skills from those same guides and commands. Keep validation, defaults, permissions and migration logic in the CLI. Skills should link to the matching release documentation and use structured results without parsing terminal prose.

## CI and deployment plans

Use the [portable CI workflow](../adr/0003-deployment-workflow.md#ci-integration) and [versioned tool image](../adr/0031-deployment-engine.md). Check the selected cluster, required capabilities and [identity permissions](../adr/0030-kubernetes-access.md) before changes. A read-only pipeline can produce a [saved plan](../adr/0032-saved-plans.md) for a separate authorized deployment stage. A trusted pipeline can run both stages together.

## Trust and compatibility

Use [profile inventories](../adr/0033-disconnected-installations.md) and [artifact verification](../adr/0034-artifact-trust.md) from P0. Before claiming P1 support, exercise disconnected installation, signed releases and strict plan approvals. Apply the [version policy](../adr/0035-version-support.md) and [provider admission rules](../adr/0036-provider-admission.md) to the published matrix. Attach [evidence](validation.md#trust-and-support-checks) to release reviews.

## Operating defaults

- [Scheduled maintenance](../adr/0023-scheduled-maintenance.md) keeps routing expiry independent of cleanup and CLI uptime.
- [Security qualification](../adr/0024-security-qualification.md) governs installation exceptions and mandatory safeguards.
- [Release storage](../adr/0025-release-storage.md) supports volumes and S3 independently of the runtime cache.
- [Versioned contracts](../adr/0026-versioned-contracts.md) govern configuration, upgrades and historical manifests.

**Configuration and ownership.** Use `next-infra.yaml` and an optional `next-infra/<environment>.yaml`. Merge maps recursively and replace lists and scalar values. Resolve explicit variable references after merging, then validate types and required values. Show override origins without printing secrets. Require an explicit deployment environment for changes. Discovery reads only the selected context and resources required for the plan. Track ownership and never delete external infrastructure.

**Routing and assets.** Use the [release signal contract](../adr/0002-release-routing.md). Serve verified release directories from a read-only HTTP origin behind HAProxy. Upload to a new directory, verify the manifest, then enable that release in the routing map. Keep writable publication separate from public reads. Test every hop before switching traffic. Serve appropriately versioned immutable files with long cache lifetimes. Avoid immutable caching for mutable public filenames.

**Deployment safety.** Resolve conflicting [deployment drift](../adr/0027-deployment-state.md#drift) before applying changes. Serialize conflicting changes per application and environment. Use a Kubernetes Lease for coordination and condition changes to the authoritative release record on its observed version and current operation identity. Treat lease expiry alone as insufficient protection from a resumed worker. Reject obsolete map updates, reconcile observed traffic and test worker interruption. Local deployments use a project-scoped lock. Never infer approval to roll back from monitoring signals.

**Cache safety.** Start with separate metadata and payload keys, explicit generation records and bounded capacity. Prefer a no-eviction Valkey profile with explicit payload expiration and cleanup. Check failed writes and capacity pressure. In production start by testing append-only persistence with one-second synchronization. After uncertain promotion or restore, issue a fresh namespace identifier from durable deployment state outside the affected cache. Quarantine previous entries and allow bounded public recomputation until participating replicas have reconciled. A disconnected writer must never publish into the new namespace. If coordination cannot establish that boundary, keep shared reuse disabled and report degraded service. Test before claiming recovery guarantees.

**Build and release.** Gate changes with lockfile, type, unit and relevant production-fixture checks. Run the pinned reference matrix on release candidates and after dependency changes. Schedule a nonblocking weekly canary check once CI exists. Record dependency versions, licenses, SBOM, artifact digests and scan results. Keep packages unpublished during contract discovery. Publish only after independent adoption tests and explicit release approval.

**Recovery and sizing.** Back up release manifests, assets, configuration references, image digests and the corresponding registry content. Protect secrets through the operator's secret backend. Rehearse restore in isolation. Rebuild disposable caches from trusted data. Declare workload, load limits, permitted data loss and recovery times before each HA experiment. Require zero unexpected privacy leaks, missing retained assets and ordinary rollout 5xx in deterministic tests. Derive timeouts, thresholds, resource presets and alert values from measurements. Publish failures as well as successes.

## Decisions that depend on evidence

- Cache reuse, browser signals and stale-write protection require production fixture results. Preserve unsupported boundaries even when the reference demo works.
- Qualify Garage first. Select a reference object store and Redis compatibility only after contract and operational tests.
- Select an actual lab provider, instance sizes and spending cap for a specific authorized run. No paid resources are required for initial probes.
