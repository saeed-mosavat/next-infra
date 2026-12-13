# Multi-server Next.js architecture review

13 December 2026 · Design baseline against [specification 0.1](../../nextjs-selfhosting-project-spec.md). All combinations are **Planned**. Source inspection establishes hypotheses for [tests](validation.md), not certification. See the [delivery sequence](backlog.md) and [glossary](../../GLOSSARY.md).

## Accepted product scope

Original project code uses [Apache-2.0](../../LICENSE). See [ADR 0008](../adr/0008-project-license.md) for the licensing decision.

Teams can adopt the toolkit in an existing application without cloning the reference project. The default home for deployment configuration is the application repository. A separate infrastructure repository can deploy a published application image. Both workflows support unattended CI.

The [optional wizard](../adr/0003-deployment-workflow.md) discovers the environment and writes reviewable YAML. Handwritten YAML follows the same path through prerequisite checks, validation, a change preview and deployment. [ADR 0020](../adr/0020-configuration-and-secrets.md) supports a single base file with optional environment overrides and explicit variable substitution. Validate required values before deployment. Preview the merged result with override sources and redacted credentials.

Keep application settings separate. Accept protected local or process inputs, Kubernetes Secrets and existing Kubernetes secret integrations. Generate credentials only for newly provisioned infrastructure, preserve them on repeated runs and require explicit rotation.

[Provisioning](../adr/0004-provisioning-boundary.md) is independently selectable per supported component. For example, a team can keep its ingress and object storage while provisioning a cache. Start locally with Compose, support existing Kubernetes clusters first for real deployments, then add fresh Linux servers. Routine releases leave infrastructure ownership unchanged. No hosted control plane or permanent management agent is required.

[First-release cache integration](../adr/0005-configuration-only.md) requires only dependencies and configuration. No application SDK, cache wrappers or changes to queries, mutations or rendering are in P0. Keep native invalidation and cross-replica reuse in scope. Report any unproven guarantees explicitly. ADR 0001 defines when stronger guarantees can be claimed.

[Cache outage policy](../adr/0006-cache-outages.md) allows bounded regeneration of public, recomputable content. A restored connection alone cannot establish that the cache reflects changes made during the outage. Test recovery across all replicas before claiming C12 support.

## Public traffic and TLS

[ADR 0021](../adr/0021-ingress-and-tls.md) defines two P0 paths. A fresh installation can expose HAProxy directly with an operator-supplied certificate. A team with existing ingress can terminate TLS there and forward to an internal HAProxy. In Kubernetes, install HAProxy in the cluster by default. An external HAProxy must follow the same [release routing](#release-routing-in-p0) and [proxy tests](validation.md#ingress-and-tls).

The public edge replaces untrusted forwarding headers. Internal hops accept forwarded identity and scheme only from configured upstreams. Preserve the public host, query, cookies, navigation headers and streaming through every hop. Keep dynamic response caching off by default. Allow local HTTP and report DNS targets and connectivity without modifying records. P1 adds certificate automation and redundant ingress.

## Release routing in P0

[ADR 0002](../adr/0002-release-routing.md) makes browser continuity a first-release requirement. Test two distinct builds during the initial framework probes. For the reference design, expose each release through a separate backend pool and map verified release identifiers to those pools at the proxy. Switch new visits only after the new pool and its assets pass readiness checks. Keep supported old requests on their matching pool. Rollback reverses the default destination while accounting for tabs already running the newer build.

Follow the [release cache lifecycle](../adr/0012-release-cache-lifecycle.md). Isolate all cached values including fetch results by release and propagate relevant invalidations across both pools. Automatically reclaim retired runtime caches after a configurable grace period. Optional P1 warming targets only explicitly selected public routes. Measure peak capacity during overlap. Require both the Compose and Kubernetes paths to pass D01–D03. Use dynamically managed HAProxy maps with a proxy-independent routing policy. Verify the signal rules in ADR 0002 with browser traces.

Default to one hour and at most two retained releases, whichever limit is reached first. Keep immutable assets for seven days independently. Size each retained pool separately. For example, ten active replicas plus two replicas for each of two retained releases means fourteen running replicas before rollout surge. The replica counts are illustrative.

After retirement, recover safe navigation on the active release with a bounded reload. Unsaved state may be lost. Explicitly fail expired Server Actions and ambiguous mutations without automatic replay.

## Testing environments

Use Compose for application behavior and local Kubernetes for chart and rollout checks. At milestones, use [disposable labs](../adr/0007-disposable-test-labs.md) for cross-host verification and HA qualification. The [validation procedure](validation.md#real-infrastructure-procedure) separates test provisioning from the customer installation workflow. Provider, budget and machine sizes remain open.

## First proof

Can a second process serve the same public content without recomputing it, then respect a change initiated elsewhere? Prove this independently for Pages ISR, classic App ISR and fetch, then both routers within one hybrid production build. Follow immediately with a dedicated Cache Components build. Test hybrid plus Cache Components separately. Never silently enable it.

Use the [TypeScript monorepo](../adr/0009-monorepo.md) with pnpm workspaces for examples/{pages,app,hybrid,components}, packages/{incremental,components,valkey,s3}, deploy/{compose,haproxy,helm}, tests/{contracts,browser,failure} and scripts. Extract shared codecs only after comparing real entries. Keep the existing app integration to a handler dependency, merged config and credentials for basic ISR. Test JS, TS and standalone tracing from a workspace.

    browser → HAProxy → A / B / C (same image per release) → counted fixture origin
                 ↓                ↓
          retained assets     private Valkey primary

Build once per fixture per release. Publish a manifest binding revision, deployment ID, build ID, image digest, config references, schema and asset checksums. Verify assets before admitting traffic. Separate build-time public values from runtime secrets. Protect the image and use build secrets for action keys. Keep matching replicas on the same key. Revoke unsafe releases even inside retention under [ADR 0018](../adr/0018-release-history.md#revocation-takes-precedence-over-retention). Test key rotation and rollback with compatible application schemas.

## Evidence and risk register

[Next support](https://nextjs.org/support-policy) lists 16 active and 15 maintenance. The latter listing conflicts with the two-year window from October 2024. Defer 15 pending clarification and demand. Live [npm metadata](https://registry.npmjs.org/next/16.5.1) gave stable 16.5.1 (MIT, Node ≥20.9). [Node distribution](https://nodejs.org/dist/index.json) and [schedule](https://github.com/nodejs/Release/blob/main/schedule.json) gave active LTS 26.15.0 and maintenance 24.24.0 and 22.24.0. The accepted initial target is the latest patched stable Next.js 16.x release on Node.js 26 LTS only. Recheck and pin exact patches at implementation. Expand after the reference matrix passes. The five latest [published advisory records](https://github.com/vercel/next.js/security/advisories) checked list 16.4.5 fixes. Recheck all advisories, lockfile, React, image and SBOM before shipping. Pin every tool and service by version or digest at qualification. Canary is informational.

| Priority | Evidence in Next 16.5.1 | Design implication and deciding experiment |
|---|---|---|
| Blocker | [Incremental set errors are caught](https://github.com/vercel/next.js/blob/v16.5.1/packages/next/src/server/lib/incremental-cache/index.ts#L866-L874) | Drop a write during Pages revalidation. Observe endpoint result, backend commit and B independently. A strict mutation needs an explicit confirmed invalidation path. |
| Blocker | [Regeneration can write the previous value on failure](https://github.com/vercel/next.js/blob/v16.5.1/packages/next/src/server/response-cache/index.ts#L516-L606). The public handler receives no reliable paired render token. | A generation sampled at set can bless old work. Run C10 before promising safety. An app wrapper can fence only the work and publication it controls. A surrounding ISR page could still republish old HTML. |
| Blocker | [Custom handler replaces filesystem selection](https://github.com/vercel/next.js/blob/v16.5.1/packages/next/src/server/lib/incremental-cache/index.ts#L231-L253) | Compare prerendered paths with runtime-only paths. Late seeding after invalidation can resurrect old content even on an empty key. Require a valid build snapshot or regenerate. |
| High | [Singular](https://nextjs.org/docs/app/api-reference/config/next-config-js/incrementalCacheHandlerPath) and [plural](https://nextjs.org/docs/app/api-reference/config/next-config-js/cacheHandlers) contracts differ. [Plural types](https://github.com/vercel/next.js/blob/v16.5.1/packages/next/src/server/lib/cache-handlers/types.ts#L6-L116) define pending writes, stream ownership and soft tags. | Disable incremental memory by default. Test default and remote separately, pending rejection, lazy refresh, expiration and independent readers. Exclude private caching. |
| High | [Build logic](https://github.com/vercel/next.js/blob/v16.5.1/packages/next/src/build/index.ts) uses a constant ID with deploymentId unless generateBuildId is supplied. [deploymentId](https://nextjs.org/docs/app/api-reference/config/next-config-js/deploymentId) does not route requests. | Test default and explicit unique IDs. Compare [Pages](https://github.com/vercel/next.js/blob/v16.5.1/packages/next/src/shared/lib/router/router.ts#L560-L630), [Flight](https://github.com/vercel/next.js/blob/v16.5.1/packages/next/src/client/components/router-reducer/fetch-server-response.ts#L626-L628), [hydrated actions](https://github.com/vercel/next.js/blob/v16.5.1/packages/next/src/client/components/router-reducer/reducers/server-action-reducer.ts#L131-L187) and [plain forms](https://github.com/vercel/next.js/blob/v16.5.1/packages/next/src/server/lib/server-action-request-meta.ts#L34-L48). |
| High | [Custom image cache is opt-in](https://github.com/vercel/next.js/blob/v16.5.1/packages/next/src/server/next-server.ts#L912-L940). [Image keys](https://github.com/vercel/next.js/blob/v16.5.1/packages/next/src/server/image-optimizer.ts#L374-L388) lack a separate release dimension. | Qualify shared image storage in P0. Keep native local storage available with a release-specific writable cache directory. |

## Reuse assessment

**Accepted evaluation strategy.** The project owns the [compatibility suite](validation.md#cache-handler-comparison). Compare native Next.js, the official Redis example, ForteDigital and a minimal experimental adapter before selecting code to reuse. Decide separately for incremental caching and Cache Components. No implementation has been selected.

* [Official ISR sample](https://github.com/vercel/next.js/blob/v16.5.1/examples/cache-handler-redis/cache-handler.js#L136-L169) restores binary and map data but separates value and tag-index writes. Pause between them and invalidate. [Remote sample](https://github.com/vercel/next.js/blob/v16.5.1/examples/cache-handler-redis/remote-cache-handler.js#L153-L225) illustrates stream encoding and clock-based tags. Test clock skew and memory limits. Treat both as MIT reference material.
* [Neshca 1.9.0](https://registry.npmjs.org/@neshca/cache-handler/1.9.0) is MIT with a Next peer range below 15. Exclude from the 16 trial.
* [ForteDigital 3.4.0](https://registry.npmjs.org/@fortedigital/nextjs-cache-handler/3.4.0) is MIT and accepts ≥16.1.5. Its [matrix](https://github.com/fortedigital/nextjs-cache-handler#compatibility-matrix) excludes Cache Components. Reuse its [test scenarios](https://github.com/fortedigital/nextjs-cache-handler/tree/a235e12fd37b0ff417d8b2dcc4d4b7a4a263c50f/examples/redis-minimal/e2e/isolated) for initial reads and overwrites. Compare against native behavior and a minimal adapter before adopting. Require C01–05, C07–10, C12 and N02 evidence for claimed scope. Preserve notices for copied code.

## First-release storage

[ADR 0010](../adr/0010-hybrid-cache-storage.md) advances hybrid storage to P0. Teams can choose Valkey alone or add S3-compatible storage without application changes. An S3 outage leaves inline reads and invalidation operational. Regenerate eligible content within bounds and resume object storage automatically without spilling large entries into Valkey. The functional release must also pass the [hybrid and isolation tests](validation.md#hybrid-storage-and-isolation) on real services. Redis compatibility is conditional on the same provider passing the contracts on a pinned version and topology.

[ADR 0011](../adr/0011-object-storage-portability.md) allows one storage installation or separate endpoints for runtime payloads, assets and release manifests. P0 supports operator-managed endpoints. Test Garage first and evaluate SeaweedFS if needed. See the [provider comparison and qualification plan](object-storage.md).

## Native image optimization

[ADR 0015](../adr/0015-native-image-caching.md) keeps the native optimizer in both modes. In shared mode, enable `images.customCacheHandler` on qualified builds and route IMAGE entries through the singular handler. Preserve the full opaque image key inside the release namespace. In local mode, leave image handling with Next.js while page and data handlers remain configured. The choice of image storage does not change application replica counts or provision a cache per replica.

## Deployment safety in P0

Follow [ADR 0019](../adr/0019-application-builds.md) for build and registry scope. The [application contract](application-contract.md) covers the reference Dockerfile, custom builds, prebuilt images and validation schedule.

[ADR 0017](../adr/0017-deployment-safety.md) requires one deployment operation at a time per application and environment. Check capacity, configuration, image integrity, assets, readiness and functional smoke tests before switching new visits. Block proven capacity shortfalls unless explicitly overridden. Keep retained releases intact. Built-in checks work without application changes and teams can add health endpoints and smoke tests.

Before activation, a failed check leaves the current release serving traffic. After activation, surface failures and the available rollback targets. Only an explicit operator request starts rollback. Verify the target image, configuration, assets and readiness before switching back. Keep the newer release's sessions subject to the same retention and safe recovery policy. Database changes remain the application's responsibility.

## Release history and manual rollback

[ADR 0018](../adr/0018-release-history.md) separates three configurable lifetimes. Previous releases accept requests for up to one hour with at most two retained. Immutable assets remain publicly served for seven days by default. Preserve rollback artifacts for the last ten releases for up to 30 days. Protect anything still needed by live releases. History can show an ineligible target after its artifacts expire.

The CLI combines orchestrator metadata with durable manifests stored independently of Valkey and the operator workstation. Preview the current and target releases, eligibility, required references and application-supplied checks. Application teams assess database compatibility. Require confirmation or authorized `--yes`. Restore retained capacity or recreate retired replicas from immutable artifacts, verify assets and run the same readiness and smoke checks before switching. Preserve the active release on failure.

## Application scaling

[ADR 0016](../adr/0016-independent-scaling.md) supports fixed replicas and optional CPU-based autoscaling in P0. Eight Next.js replicas in one release share the same logical cache. Scaling the application leaves Valkey, object storage and proxy topology unchanged. Check [CPU requests and resource metrics](https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/) before enabling HPA. Keep retained release sizing independent.

Estimate each rollout phase using effective resource requests after preset overrides. Compare requested CPU and memory against remaining capacity per eligible node under [topology spread constraints](https://kubernetes.io/docs/concepts/scheduling-eviction/topology-spread-constraints/). Show current demand, temporary overlap, draining workloads and potential autoscaling growth separately. Flag known connection and capacity limits on shared dependencies. Identify unknown limits explicitly. Recheck before activation because a plan does not reserve resources.

## Valkey deployment profiles

[ADR 0014](../adr/0014-valkey-topology.md) selects standalone for the local demo and Sentinel for production HA. Smaller installations can use either. Use primary reads for authoritative state. Production persistence defaults on and remains configurable. Defer Cluster. Qualify standalone outages and Sentinel promotions separately through [C12 and N03](validation.md#sentinel-promotion-and-recovery).

## Shared invalidation

[ADR 0013](../adr/0013-tag-generations.md) selects shared tag generations for P0. Check authoritative state on eligible lookups without relying on notifications or persistent per-replica memory. Protect tag history under capacity pressure. Missing history for an existing value requires a safe miss or namespace quarantine. Only initialize generations when their history is known. Validate the [recovery defaults](delivery.md#operating-defaults) against disconnects, promotion and delayed writers.

## Observability

[ADR 0022](../adr/0022-observability.md) keeps the toolkit usable offline without monitoring services. P0 includes private diagnostics, structured logs and counters. P1 provides optional self-hosted or operator-supplied metrics, dashboards, traces, centralized logs and alert rules. See the [monitoring tests](validation.md#observability-and-privacy).

## Provider contracts to validate

1. **Entry store** reads entry and relevant tag state from one consistent primary snapshot. Preserve opaque keys inside app, environment, family, schema and release isolation. Encode bounded, versioned data including status, headers, cacheControl, time units, buffers, typed arrays and maps. Corruption or unknown kinds produce measured misses. Physical TTL must cover permitted stale use. Never log raw keys.
2. **Invalidation** distinguishes stale, immediate expiry and blocking regeneration. Keep tag state shared across affected releases even when values are isolated. Preserve path semantics per router. Compare observed generations atomically on publish when available. Never let eviction reset a generation to an apparently valid default. On uncertain metadata loss quarantine the namespace and rebuild from origin. See [ADR 1](../adr/0001-invalidation.md).
3. **Coordination** starts with no distributed lock around framework renders. In later coordination experiments test expiring owner tokens, conditional renewal and release, fenced publication, bounded waits and admission limits. [Sentinel](https://valkey.io/topics/sentinel/) can lose acknowledged writes. Recovery needs an independent reconciliation source or cold restart with a new epoch. Cluster requires a separate slot design.
4. **Payload store** automatically places each complete payload in Valkey or S3-compatible storage based on entry kind and serialized size. P0 requires no placement configuration. For S3 require immutable unique PUT, verified GET, missing-object handling, inventory and idempotent DELETE. Upload before conditional pointer publication. Collect orphans after a grace period covering live readers. Test custom endpoint, CA, region, path style, prefix, credential rotation and retry limits independently with the selected reference server and an operator-supplied [MinIO](https://github.com/minio/minio) endpoint. Verify maintenance and licensing before qualification. Never require S3 for coordination.
5. **Asset origin** serves verified release manifests over HTTP with MIME, compression and cache headers. Version mutable public files explicitly. Missing live assets block activation. Retain them independently of cache cleanup. See [ADR 2](../adr/0002-release-routing.md).
6. **Trust boundary** uses non-root images, restricted service accounts, backend ACLs/TLS and network isolation. Validate hosts and replace untrusted forwarding headers. Preserve origin, cookies, query, RSC and Accept. Disable mutable response caching and ambiguous retries. Restrict image origins and admin routes. Keep fixture controls private. Limit body sizes, connection time, retries and origin concurrency. Separate process liveness from traffic readiness.

Read the [Pages](https://nextjs.org/docs/pages/guides/self-hosting) and [App](https://nextjs.org/docs/app/guides/self-hosting) guides together. Neither guide substitutes for a two-release browser trace.
