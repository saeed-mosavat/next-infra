# Production-grade, multi-server Next.js self-hosting

**Project requirements and engineering handoff**  
**Working name:** `nextjs-selfhost-at-scale` (not reserved)  
**Revision:** 0.1 · 12 December 2026  
**Status:** Proposed requirements; no implementation or performance claims  
**Audience:** Engineering teams, infrastructure operators, contributors, and Codex

## Reading revision 0.1 after architecture review

The original requirements and phase assignments below preserve the proposal. Follow the [accepted decisions](docs/adr/), [delivery order and issue mapping](docs/architecture/backlog.md) and [current validation gates](docs/architecture/validation.md) for implementation. Section 14 records the original questions. The following refinements apply without implying runtime support.

| Original section | Accepted refinement |
|---|---|
| §§4–6, 12 | [ADR 0010](docs/adr/0010-hybrid-cache-storage.md) brings hybrid C13 to P0. [ADR 0011](docs/adr/0011-object-storage-portability.md) trials Garage first. Existing MinIO remains P1. [ADR 0015](docs/adr/0015-native-image-caching.md) moves shared image qualification to P0. C06 remains mandatory for production. |
| §§7–8, 12 | [ADR 0001](docs/adr/0001-invalidation.md) limits confirmed invalidation to proven operations. [ADR 0002](docs/adr/0002-release-routing.md) advances D02 to P0. [ADR 0017](docs/adr/0017-deployment-safety.md) requires operator-initiated rollback after activation. [ADR 0018](docs/adr/0018-release-history.md) excludes revoked releases. |
| §§9–11 | Use the [CI and cluster checks](docs/architecture/validation.md#ci-and-cluster-checks) and [operator workflows](docs/architecture/delivery.md#reusable-operator-workflows). Section 10.1 remains illustrative. |
| §§13–15 | [ADR 0028](docs/adr/0028-toolkit-distribution.md) reserves 1.0 for P1. Apply the [trust and support checks](docs/architecture/validation.md#trust-and-support-checks) and revisit evidence-dependent choices at the planning checkpoints. |

## 1. Executive summary

Build an open-source repository and reusable tooling that enable teams to deploy an existing Next.js application reliably on several self-managed servers, without relying on Vercel or any cloud provider's managed services. The repository should be both a runnable reference architecture and a set of independently adoptable components. A team should be able to clone the example, exercise failure scenarios locally, and then integrate its own application and infrastructure without adopting an entirely new platform.

The central challenge is not simply starting several containers. Independent Next.js processes can produce inconsistent cached content, regenerate the same data, and serve incompatible build artifacts while a deployment is in progress. The project must address distributed caching and invalidation, deployment compatibility, static assets, streaming, health and failure handling, security, and measurable operational behavior together.

**Pages Router (`pages/`), App Router (`app/`), and hybrid applications using both are first-class requirements.** Teams must not be required to migrate routers to use the tooling. App Router applications must have a documented path both with and without Cache Components, subject to the Next.js version's supported features.

The preferred reference stack is native Next.js on Node.js, OCI containers, HAProxy, Kubernetes (including K3s), and Valkey. This is a default, not a mandatory stack. Operators must be able to use existing infrastructure, such as NGINX, Redis, MinIO, Ceph or other compatible services, through documented configuration and tested integration boundaries.

## 2. Scope and priorities

Requirements use **MUST** for mandatory behavior, **SHOULD** for desirable behavior, and **MAY** for optional extensions. Delivery priority is indicated by P0 (first functional release), P1 (production reference release), and P2 (later expansion). A requirement can be mandatory for production without being part of P0.

### 2.1 Goals

- Deliver a runnable multi-replica local environment and a deployment that can actually span independent physical or virtual servers.
- Preserve the native Next.js runtime and router semantics; use documented APIs before internal hooks or framework patches.
- Make a cache entry created by one replica reusable by another when Next.js permits caching. Do not equate this with sharing all build files over a network filesystem.
- Propagate invalidation between replicas and document consistency guarantees, stale-serving rules and failure modes.
- Support rolling releases, predictable version compatibility, rollback and old asset retention; provide a stronger version-aware deployment option.
- Make alternative infrastructure tools replaceable without rewriting application business logic.
- Supply reproducible tests, benchmarks, configuration examples, operational runbooks and upgrade guidance.
- Keep an entirely open-source, self-managed deployment path available, including TLS, registry and CI/CD where those components are deployed. A disconnected installation SHOULD be possible with mirrored dependencies and images.

### 2.2 Non-goals

- A general-purpose PaaS, hosted SaaS, Vercel clone, or replacement for Kubernetes.
- A fork of Next.js, replacement router, custom rendering engine, or obligatory migration to App Router.
- Guaranteed exactly-once rendering or instantaneous global consistency under every network partition.
- Transparent caching of authenticated, personalized or otherwise private responses.
- General-purpose database, session store or application migration management; provide integration contracts instead.
- Supporting every historical Next.js version, every orchestrator, or every possible combination of infrastructure products from day one.
- Multi-region active/active, CDN edge stitching and a custom Next.js deployment adapter are future investigations, not prerequisites for multi-server hosting.

## 3. Problems the project must solve

| Problem | Why a basic multi-container deployment is insufficient | Required outcome |
| --- | --- | --- |
| Independent runtime caches | Each process can generate and retain different output. Container restart may discard it. | Shared entries and predictable reuse across replicas. |
| Distributed invalidation | An update through one server can leave other servers using stale entries, especially with local caches. | Correct path/tag invalidation and recovery after missed notifications. |
| Cache stampede | Many requests can trigger duplicate renders or expensive upstream calls. | Bounded regeneration concurrency, with a tested scope of coordination. |
| Cache serialization | Framework entries may contain binary data, maps, streams, metadata and different cache entry kinds. | Lossless, version-aware round trips and safe rejection of unknown formats. |
| Version skew | During a rollout, browsers can request scripts, JSON, RSC payloads or actions from an incompatible release. | Compatible routing or explicit, bounded recovery; retained assets. |
| Cold deployments | A new replica or release can trigger avoidable regeneration and backend spikes. | Compatible cache reuse and optional controlled warming. |
| Image optimization | Independent image caches duplicate CPU and disk use. | Native or external shared image strategy with correct variant handling. |
| Reverse proxy behavior | Buffering, incorrect forwarding or response cache keys break streaming or leak data. | End-to-end protocol fidelity and safe security defaults. |
| Availability | Multiple containers on one machine do not survive host loss; shared cache or proxy can become a single point of failure. | Explicit failure domains, health checks, bounded recovery and HA topology. |
| Operational drift | Build IDs, secrets, versions and configuration can differ across replicas. | Immutable artifacts, configuration validation and reproducible releases. |
| Framework upgrades | Next.js changes cache contracts, deployment signals and feature availability. | Version-specific adapters where needed, integration tests and a support matrix. |

## 4. Architecture and deployment profiles

### 4.1 Logical architecture

```mermaid
flowchart TD
  U[Clients] --> LB[Reverse proxy / load balancer]
  LB --> RT[Release routing / Kubernetes Services]
  RT --> A[Next.js replica A]
  RT --> B[Next.js replica B]
  RT --> C[Next.js replica C]
  A --> K[Shared cache and coordination]
  B --> K
  C --> K
  A -. optional payloads .-> O[Shared object storage]
  B -. optional payloads .-> O
  C -. optional payloads .-> O
  LB -. immutable assets .-> S[Asset origin]
  CI[Self-hosted build and release pipeline] --> REG[OCI registry]
  REG --> A
  REG --> B
  REG --> C
  CI --> S
  A -. telemetry .-> M[Observability]
  B -. telemetry .-> M
  C -. telemetry .-> M
  LB -. telemetry .-> M
  K -. telemetry .-> M
```

This is a logical diagram, not a requirement for separate services at every boundary. For example, HAProxy may implement both load balancing and release routing. Object storage is optional when using a cache backend that stores values directly. The shared cache and asset origin serve distinct purposes.

### 4.2 Profiles

| Profile | Purpose and minimum components | Priority |
| --- | --- | --- |
| Local demo | Docker Compose, HAProxy, at least two (preferably three) replicas, Valkey and demo origin; optional object storage overlay. | P0 |
| Existing Kubernetes | Helm chart, existing ingress or reference HAProxy, multiple replicas, configurable external or bundled cache, health checks, release and rollback examples. | P0/P1 |
| Self-managed production HA | Multi-node K3s or upstream Kubernetes, redundant ingress/LB, HA cache, durable asset origin, monitoring, rollout strategy, backups and documented recovery. | P1 |
| Existing non-Kubernetes infrastructure | Document how to use portable cache packages and containers; Docker Swarm or Nomad integration after demand and testing. | P2 |

P0's local profile demonstrates multi-process behavior, not physical host redundancy. Production profile MUST validate replica placement across nodes and the availability of its control plane and dependencies. A bundled single cache pod is a demo option, not an HA recommendation.

## 5. Infrastructure portability and bring-your-own services

### 5.1 Provider support policy

Do not create a mandatory monolithic stack. Separate application integration, provider configuration, deployment assets, and optional platform provisioning. A provider-neutral interface should describe required behavior, not promise that every product is interchangeable. Favor existing protocols (Redis protocol, S3-compatible API, OCI, HTTP, OpenTelemetry) over custom protocols. Add product-specific code only where behavior differs.

Support status in the published documentation MUST be explicit: **Reference** (maintained default with end-to-end tests), **Compatible** (documented, pinned and contract-tested), **Experimental** (known gaps or partial tests), or **Planned** (not supported yet). The table below specifies intended delivery targets, not existing certification.

| Capability | Reference target | Alternative / integration target | Priority |
| --- | --- | --- | --- |
| Reverse proxy / LB | HAProxy | NGINX OSS, Traefik; Envoy later | P0 HAProxy; P1 NGINX; P2 others |
| Orchestration | Kubernetes, K3s | Existing conformant Kubernetes; Compose for demo; Nomad/Swarm later | P0/P1 |
| Cache and coordination | Valkey | Redis (evaluate version, topology, client and license); other engines only if semantics are proven | P0 Valkey; P1 Redis |
| Optional shared blob storage | S3-compatible endpoint, SeaweedFS reference | Existing MinIO, Ceph RGW, Garage; RustFS candidate | P1 S3 adapter + MinIO contract tests; additional implementations phased |
| Immutable asset origin | HTTP server plus release-scoped storage | S3-compatible storage through an asset gateway, existing NGINX origin, suitable RWX storage | P0 local retention; P1 shared origin |
| Shared filesystem (optional) | Existing Kubernetes RWX PVC | NFS, CephFS | P2 runtime payload adapter; P1 asset-origin option |
| Images | Native `next/image` | Native shared handler when supported; external imgproxy with custom loader | P0 native; P1 shared strategy |
| Rollouts | Kubernetes Deployment/Service | Blue-green via scripts or Argo Rollouts; Flux/Argo CD GitOps | P0 rolling; P1 blue-green/version routing; P2 GitOps examples |
| Builds / registry | Docker BuildKit, OCI registry | Podman/Buildah, Harbor, existing registries | P0 OCI; P1 self-hosted registry recipe |
| CI/CD | Portable scripts | Forgejo Actions, GitLab self-managed, Jenkins, existing CI | P0 scripts; P1 one fully self-hosted example |
| Bare-metal TLS / ingress | Existing TLS endpoint, HAProxy | cert-manager, internal CA, Keepalived VIP, MetalLB when appropriate | P1 |
| Telemetry | Prometheus, Grafana OSS, OpenTelemetry | Existing OTLP/Prometheus systems; Loki or other log backend | P1 |

For all alternatives, check upstream maintenance and license, specify the exact versions/topology tested, and document unsupported features. The OSS reference must not depend on proprietary extensions or commercial licenses. Existing deployments may use compatible services under their own licenses. Do not require accounts with third-party cloud providers; public package repositories may be used for installation unless operating in offline mode.

**MinIO decision:** existing MinIO installations MUST be a compatibility target of the S3 interface. Do not make upstream MinIO community server the greenfield default: as of this document, its source repository states it is no longer maintained [R12]. Document the exact tested server versions, the maintenance/security caveat and migration options. A working endpoint does not imply a supported or secure server lifecycle. Do not fetch an obsolete public image by default.

### 5.2 Storage and coordination are different capabilities

- Valkey/Redis is the initial source of truth for cache metadata, tag generations, coordination and small/medium cache values. Direct value storage is the simplest P0 approach.
- An optional S3-compatible blob adapter SHOULD support large payloads and shared asset origin workflows. Object storage alone does not provide equivalent tag indexing, atomic multi-key transactions or distributed lease semantics.
- MinIO, SeaweedFS and Ceph RGW integration MUST use the same S3 client abstraction where possible. Configure endpoint, TLS/CA, region, path-style addressing, bucket, prefix, credential source, timeouts and retry limits; do not assume AWS infrastructure, default credentials or all S3 features.
- A shared filesystem is not a replacement for tag invalidation and distributed coordination. Never mount an entire writable `.next` directory across builds or application replicas.
- External services MUST be selectable independently of bundled services. Document network access, ACLs, credentials, provisioning responsibility, backup/retention and required capabilities for each external dependency.

## 6. Next.js compatibility requirements

### 6.1 Version policy

Start with the latest security-patched stable Next.js 16.x release at implementation time, at least 16.2 where the documented image-cache and Pages Router skew changes are needed. Pin exact patch and supported Node.js LTS versions in examples and test fixtures. Add a Next.js 15.x maintenance compatibility profile if its upstream support window and user demand justify it; earlier releases are best effort only. Do not use a canary release in the default production stack. Validate the official support policy before each release [R13].

Use a feature/version matrix rather than assume that configuration options, data structures, router behaviors and deployment identifiers are identical across major and minor releases. CI SHOULD exercise the oldest and newest supported patch/minor targets and a non-blocking upstream canary compatibility job. No claim of support until tests pass. Do not enable a feature unavailable in the selected version.

### 6.2 Router and rendering coverage

| Functionality | Pages Router | App Router (classic caching) | App Router (Cache Components) |
| --- | --- | --- | --- |
| Static generation | `getStaticProps`, `getStaticPaths` | Static routes, `generateStaticParams` | Prerendered shell and explicitly cached components where supported |
| Time-based ISR | `getStaticProps` `revalidate` | Route/data revalidation | `cacheLife` / supported cache semantics |
| On-demand revalidation | API route `res.revalidate(path)` | `revalidatePath`, `revalidateTag`, `updateTag` as supported | Supported tag/path APIs and cache life semantics |
| Dynamic SSR | `getServerSideProps` | Dynamic rendering, request APIs | Dynamic holes and request-specific content |
| Client navigation | `next/link`, `/_next/data/` requests where applicable | RSC, prefetch, navigation | RSC, prefetch, streaming |
| HTTP endpoints | API routes | Route Handlers | Route Handlers, as supported |
| Server Actions / Functions | Not a native Pages Router requirement | Supported | Supported |
| Draft/preview, authentication | Private, no shared public cache | Private, no shared public cache | Private, no shared public cache |
| Image optimization and static assets | Required | Required | Required |
| Streaming / Suspense / PPR | Not an App Router feature requirement | Streaming required where used | Streaming and supported PPR required |

P0 MUST include runnable fixtures for Pages Router, classic App Router, and a hybrid application with non-conflicting route paths. Cache Components MUST have a dedicated fixture and passing compatibility tests by the first supported production release; target P0 if practical. Hybrid with Cache Components is a separate compatibility case to test, not an assumption. If the selected Next.js version restricts a hybrid mode, report the exact restriction. Do not force Cache Components or change application rendering behavior implicitly.

Additional test cases: dynamic routes, fallback modes (`false`, `true`, `blocking`) in Pages where valid; localization/basePath; redirects/rewrites; cookies/headers; 404 and 500 behavior; `next/image`; client navigation and browser back/forward. Router-specific tests MUST remain independent so success in one does not conceal failure in another.

## 7. Distributed cache architecture

### 7.1 Distinguish the cache layers

| Layer | Responsibility |
| --- | --- |
| Incremental/server cache (`cacheHandler`, singular) | Shared ISR for both routers, applicable route and fetch entries; native image entries on supported versions/configuration. |
| Cache Components (`cacheHandlers`, plural) | App Router `use cache` and `use cache: remote`, selected named handlers; separate stream/expiration/tag contract. |
| Request-local memoization | Preserve framework semantics; not a shared persistent data cache. |
| Browser router cache | Framework-managed client state; server invalidation cannot guarantee immediate refresh of all already-open tabs. |
| Image cache | Native custom handler from 16.2 with `images.customCacheHandler` where supported, or alternative native local/external image service. |
| HTTP reverse-proxy cache | Optional and off for dynamic routes by default; distinct from framework cache. |
| Static artifacts | Immutable files and version-aware serving; not runtime ISR entries. |
| CI build cache | BuildKit or appropriate equivalent; not runtime application data. |

Implement both documented cache-handler APIs [R3, R4]. For singular handler, preserve the complete opaque cache key and all supported entry kinds, using version-appropriate signatures for `get`, `set`, `revalidateTag` and request cache reset. Disable framework instance-local incremental cache via `cacheMaxMemorySize: 0` by default when using a distributed handler; do not assume this disables Cache Components' separate cache. For plural handlers, implement the installed version's `CacheHandler` interface including get/set, tag refresh/expiration/update semantics, soft tags, stream replay and pending writes as applicable. `use cache: private` is not a customizable shared cache backend and must not be routed into one.

### 7.2 Data model and serialization

Proposed internal components (names are illustrative, not public API commitments): `CacheCodec`, `IncrementalCacheAdapter`, `CacheComponentsAdapter`, `MetadataStore`, `TagIndex`, `BlobStore`, `LeaseStore`, `CachePolicy` and `Telemetry`. Avoid creating a broad abstraction if a narrow contract suffices.

- Cache keys MUST include application/environment isolation, cache family, schema version and deployment compatibility namespace, while preserving the original framework key identity. Never derive keys solely from URL paths. Hash keys where needed to fit backend limits; avoid logging sensitive keys.
- Preserve buffers, maps, typed data, streams, response status/headers, timestamps, tags, expiry and revalidation metadata as required by the actual framework entry. Return a fresh readable stream for each read. Bound payload size and resource consumption. No unrestricted object deserialization or executable payloads.
- Use versioned envelopes; unknown/corrupt formats must yield an observable safe miss, not crash the server or silently serve bad data. Test round trips for each supported entry kind and framework version.
- Keep build-specific HTML, RSC, generated route responses and build-dependent data isolated by release by default. Share data across releases only through an explicit compatible schema/namespace contract. Avoid cross-environment and cross-application leakage.
- Honor Next.js revalidation and expiration metadata. Backend TTL controls physical retention, not whether stale data is semantically valid. Retain stale values only for a documented grace period when allowed by framework semantics; enforce size/retention limits and distinguish stale, expired and invalidated entries.

### 7.3 Invalidation and concurrent writes

P0 MUST make path/tag invalidation visible to other replicas through authoritative shared metadata, not merely best-effort Pub/Sub. A generation or timestamp scheme, or atomic indexed deletion with race protection, is acceptable if proven with tests. Respect soft tags and differences between `res.revalidate`, stale-while-revalidate, immediate expiration and read-your-own-writes behavior where the framework supports them. Do not treat all Next.js invalidation APIs as equivalent.

Define a consistency contract: successful invalidation acknowledgment means subsequent eligible cache lookups consult sufficiently current authoritative state, under the declared healthy-backend assumptions. Already-started requests and browser caches are outside that promise. Asynchronous replica reads, failover and local L1 caches require explicit bounded-staleness policies or stricter reads. Track per-tag generations across releases when the same business data is intentionally shared; isolate release-specific tags where needed. An update from an old retained release must invalidate affected compatible data in the new release as appropriate.

Prevent the stale-write race: a render beginning before an invalidation must not be able to republish an obsolete entry as fresh after the invalidation completes. Capture relevant generations before work where the supported hook permits it, validate before commit, and reject outdated writes; if the public hooks cannot establish the necessary information, report the limitation and use a narrower app-level coordination contract. Design multi-key atomic operations with Redis Cluster slot restrictions and failover semantics in mind; do not claim cluster support without tests.

### 7.4 Regeneration coordination

P1 SHOULD reduce duplicate expensive work for hot keys under concurrent misses/revalidation. Investigate actual Next.js cache handler call lifecycle before designing a distributed lock: a `get`/`set` interface alone does not necessarily enclose the render. Start with a well-defined app-level single-flight utility for eligible fetch or regeneration work if a transparent framework-level guarantee is unavailable.

Use bounded leases, unique ownership tokens, owner-checked release/renewal, fencing or conditional write protection where correctness requires it, and bounded waiter budgets. If safe stale data exists, use it only when policy permits; otherwise wait, bypass or return a controlled failure. Test lease expiry, owner crash, network partitions and delayed writes. Do not claim exactly-once generation or use a naïve lock as proof of safety under asynchronous replication/failover.

### 7.5 Object-storage extension

P1 MUST define and test a portable S3 blob interface for large cached payloads and/or asset storage, with a documented MinIO integration. Use immutable unique blob keys, checksums and metadata pointers. Publish the blob before committing its metadata; compare invalidation generation and/or write version atomically when publishing pointers. Handle interrupted uploads, failed metadata commits, missing/corrupt blobs, concurrent writers, and readers during garbage collection. Use a grace window, a safe orphan cleanup mechanism and independent lifecycle policies. Do not assume transactional consistency across S3 and Valkey. A blob backend that loses objects should cause controlled misses for cache payloads; missing live static assets are a release integrity failure, not a normal cache miss.

### 7.6 Failure policy

Define configurable connection and operation timeouts, retry budgets with jitter, circuit breaking and backpressure. Reads may fail open as misses for public recomputable content with bounded load; strict invalidation or mutation operations must return an explicit failure if durability/acknowledgment cannot be guaranteed. Never report successful invalidation after silently losing it. Do not serve private data, indefinitely stale content, or arbitrary local fallback entries when invalidation state is unknown. Use request admission limits to avoid cascading origin overload. Document backend failure, recovery, failover, data loss and cold-start behavior separately.

## 8. Build and deployment lifecycle

### 8.1 Artifact integrity

- Build once per release using the native standalone output (`output: 'standalone'`) or a documented `next start` equivalent. Ship the same immutable image digest to every replica of that release. Include necessary `public` and `.next/static` assets or publish them to the designated origin [R8].
- Set and record deployment ID, source revision, image digest, build ID, Next.js version and cache schema version. Ensure distinct release identities and compatible Pages Router build IDs where needed; note that modern Next.js may use a constant build ID when `deploymentId` is set unless explicitly configured. Verify this against the exact release, rather than assuming every `/_next/data/` URL is unique by default.
- Keep Server Actions encryption consistent across replicas of the same build. Provide `NEXT_SERVER_ACTIONS_ENCRYPTION_KEY` securely at build time if required, never as a public build argument or log value. Treat resulting images as sensitive because the key can be embedded in the build. Do not assume a shared key makes different Server Action manifests compatible. Establish an explicit cross-release key rotation policy.
- Separate build-time variables (including inlined `NEXT_PUBLIC_*`) from runtime server variables; explain limits on promoting an identical image across environments. Avoid accidentally persisting build-time environment-specific data or exposing secrets.
- Use pinned dependencies, lockfiles, deterministic inputs, SBOM, vulnerability scans and registry integrity checks. No rebuilding at pod startup.

### 8.2 Release strategies and skew protection

P0 MUST demonstrate a standard Kubernetes rolling release with readiness and retained immutable assets, and document when native version-mismatch recovery can cause a full reload or failed action. P1 MUST provide a blue-green or equivalent release-aware topology that keeps a bounded number of prior releases routable. Native `deploymentId` detects skew but does not implement routing based on `?dpl=` [R5]. Do not claim that blue-green alone fixes existing browser sessions.

The release router should prefer a valid explicit deployment signal when present and supported, e.g. asset `dpl` query, client navigation header or Pages Router build-ID path (if unique), using an allowlisted release registry. Verify actual signals for RSC, prefetch, Pages navigation and Server Action POSTs; do not assume every request carries a deployment header. A signed or validated release cookie MAY fill documented gaps, with explicit policy for multiple tabs, missing/conflicting signals, first visits and expired versions. Release hints are untrusted and must never select an arbitrary upstream. Unknown hints should follow a safe recovery path; never automatically replay an ambiguous non-idempotent POST against a different release. Preserve authentication and CSRF protections.

Static asset policy MUST retain old content-addressed chunks and release-specific assets until the retention window closes. `public/` assets are not necessarily immutable; version mutable assets or document behavior. Asset origin must route correct paths, MIME types, cache headers and compression variants without collisions. Do not delete the previous release before its dependent clients/assets have a defined recovery path.

### 8.3 Release workflow

1. Validate source and config; run lint, unit, integration and dependency checks.
2. Build the image once, publish to OCI registry, record release metadata and publish assets atomically or verify all assets before activation.
3. Create a new replica set/service with its own immutable image and compatible cache namespace.
4. Check startup/readiness, perform targeted functional smoke tests, seed build-time cache entries if required by the selected handler/version and warm configured public routes with concurrency/rate limits. Do not overwrite fresh invalidated entries or cache personalized responses.
5. Activate new traffic through a controlled switch or canary. Continue routing supported prior-version requests to retained releases.
6. Monitor error rate, latency, skew events and cache performance. Roll back to the known previous image and matching config/assets if validation fails.
7. Drain retired releases, finish bounded in-flight requests and `after()` work where supported; remove routing and instances only when policy allows. Garbage-collect old blobs, assets and namespaces independently, with safety checks.

Database migrations are owned by the application; rolling and rollback examples MUST document expand/contract schema compatibility and that code rollback cannot undo destructive data changes. Retained old deployments must receive appropriate configuration and security updates or be retired promptly if unsafe.

## 9. Reverse proxy, Kubernetes and security

The default proxy MUST pass streaming responses without inappropriate buffering, preserve required `Host`, forwarded scheme, cookies, headers, query strings, RSC/navigation and image format negotiation. Sanitize client-supplied forwarding headers at the trust boundary and preserve correct origins for Server Actions. Document timeout, max request size, rate limit, connection draining, TLS, compression, keep-alive and retry behavior. Disable automatic retries for non-idempotent operations unless application-level safety is established. Test with both routers and HTTP/1.1 and HTTP/2 where configured.

HTTP response caching is optional. Do not blanket-cache HTML, APIs or RSC. Honor `Cache-Control`, `Vary`, request variants, `Set-Cookie`, authorization and private/no-store policies; if the proxy cannot safely distinguish variants, bypass caching. Prevent cache poisoning and user-specific data leakage. Keep app-level cache tagging and any HTTP cache invalidation strategy separate; default to no proxy caching of mutable dynamic output.

Kubernetes requirements: deploy via Helm with schema-validated values; configure resource requests/limits, startup/readiness/liveness probes, termination grace period, rollout strategy, topology spread/anti-affinity, PDBs, service discovery and optional autoscaling. Health checks should not cause a restart storm during shared-cache outages; distinguish process health from traffic readiness. Demonstrate scaling across nodes and graceful termination. Document PDB limitations during involuntary failures. Production HA MUST address proxy redundancy, control-plane quorum, cache failover, node/storage failure domains, backup and restoration, not only replica count.

Use least privilege: non-root containers, restricted service accounts, network policies where the CNI enforces them, backend authentication/TLS, secret references instead of committed secrets, private buckets, restricted revalidation and admin endpoints, and safe image remote patterns/SSRF controls. Container filesystems should be read-only where feasible with explicit writable paths for necessary temporary/cache files. No default credentials or public access to Valkey or object storage. Do not expose raw cache keys, user payloads, or secrets through diagnostics, telemetry or error messages.

## 10. Repository structure and developer experience

Suggested layout; refine before implementation. Use TypeScript for reusable packages, portable shell/Node scripts and declarative YAML/Helm, unless an ADR justifies alternatives.

```text
nextjs-selfhost-at-scale/
  README.md
  LICENSE
  CONTRIBUTING.md
  SECURITY.md
  PROJECT_SPEC.md
  AGENTS.md
  examples/
    pages-router/
    app-router/
    app-cache-components/
    hybrid-router/
    existing-app-integration/
  packages/
    cache-core/
    next-incremental-handler/
    next-cache-components-handler/
    provider-valkey-redis/
    provider-s3/
    coordination/
    config/
  deploy/
    compose/
    helm/nextjs/
    haproxy/
    nginx/
    k3s/
    release-routing/
  scripts/
    build/  release/  rollback/  warm/  cleanup/  doctor/
  observability/
    prometheus/  grafana/  otel/
  tests/
    contract/  integration/  e2e/  failure/  compatibility/
  benchmarks/
  docs/
    architecture/  adr/  providers/  routers/  runbooks/
  Makefile
```

Provide a minimal drop-in integration with an existing application: install or vendor the supported handlers, configure `next.config` without overwriting existing options, provide env/secret configuration, build, and deploy. No mandatory changes to business logic for basic shared ISR. Extra app code is acceptable for optional features such as `use cache: remote`, explicit coordination or custom image loaders, and must be documented. Provide both JS and TS config examples, and document standalone file tracing in monorepos.

Proposed operator commands: `make demo`, `make test`, `make test-e2e`, `make deploy`, `make rollback`, `make doctor`, `make benchmark`, `make clean`. These are planned interfaces, not existing commands. Use stable noninteractive scripts under them for any CI runner. Validate config before destructive actions; require explicit confirmation/flags for cleanup of retained release data. Provide idempotent install, upgrade, teardown, offline bootstrap and external-provider instructions. Do not generate a huge collection of untested manifests.

### 10.1 Example configuration model (illustrative, not final API)

```yaml
app:
  name: example
  environment: production
  image: registry.internal/example@sha256:<digest>
  replicas: 3
  routerMode: hybrid # test/documentation hint, not a Next.js switch
release:
  id: release-123
  strategy: blue-green
  retentionSeconds: 86400
cache:
  metadata:
    provider: valkey # redis also supported once certified
    existingSecret: cache-connection
  payload:
    provider: s3 # inline is the initial default
    endpoint: https://object-storage.internal
    bucket: next-runtime-cache
    prefix: example/production
    forcePathStyle: true
    existingSecret: cache-blob-credentials
  localL1Enabled: false
  schemaVersion: 1
assets:
  provider: http-origin # optional S3-backed gateway
  origin: https://assets.internal
proxy:
  provider: haproxy
  existing: false
observability:
  enabled: true
```

Separate build settings from runtime and infrastructure settings. An existing MinIO endpoint should be configured using `provider: s3` and the appropriate connection settings, not a separate business-logic implementation. Secret references in Helm should resolve to Kubernetes Secret keys or approved external secret mechanisms. Document defaults, validation, supported combinations and precedence. All numeric defaults are proposals to be validated; they are not production sizing recommendations.

## 11. Observability, benchmarks and operations

P0 MUST expose enough instrumentation to demonstrate which replica served a request and whether it reused cached data. Use a development-only diagnostic replica ID and deterministic upstream generation counter in test fixtures, not a public production administration interface. P1 SHOULD provide structured logs, Prometheus metrics, OpenTelemetry tracing and dashboards for request latency/throughput/errors, cache hits/misses/stale/invalidations by family, backend latency and errors, serialization and blob sizes, regeneration and lock contention, CPU/memory, image optimization, rollout state and skew recovery. Avoid high-cardinality labels such as raw URLs, cache keys, users or arbitrary tags.

Compare native per-process caching against shared-cache profiles and optional coordination. Use the same image, dataset and hardware, and report warm/cold tests, p50/p95/p99, throughput, upstream render count, invalidation visibility, backend memory, object-storage overhead, error rate and behavior during rollout. Record tool versions, workload, concurrency and topology. Report regressions as well as improvements. No invented performance numbers or blanket promises.

Propose initial measurable acceptance targets and then tune them on a declared test environment: zero unexpected cross-user responses and missing retained assets in deterministic tests; zero unexpected 5xx in a bounded normal rollout workload; successful invalidation respected by eligible post-acknowledgment origin lookups in healthy mode; no unbounded retry or wait; documented recovery objectives for HA dependencies. Define service-specific latency and availability SLOs with operators rather than assert universal targets.

Runbooks MUST cover cache outage and recovery, failed deploy/rollback, old asset 404s, stale-content incidents, cache format upgrades, Valkey failover, S3 issues, credential rotation, capacity/eviction, node failure, backup and restore, and incident diagnostics. Distinguish disposable cache data from essential live release artifacts.

## 12. Acceptance test plan

Run tests against actual production builds (`next build` + standalone/production server), not just development mode. Use unit tests for codecs and policies, provider contract tests against real services, Compose integration tests across directly addressable replicas and proxy, Playwright browser tests, and multi-node Kubernetes failure tests. Assertions must prove behavior, not simply return HTTP 200. Tests should pin or verify replica/release identity and use deterministic upstream counters or content revisions. The table defines release gates; use unique application namespaces per run.

| ID | Scenario | Expected result | Gate |
| --- | --- | --- | --- |
| C01 | Pages ISR: A generates, B requests | B reuses compatible entry, correct HTML and navigation data; counter confirms reuse. | P0 |
| C02 | Pages `res.revalidate` on B | Subsequent eligible requests on A follow documented on-demand semantics. | P0 |
| C03 | Pages SSR, API and preview/auth | Correct private responses, no cross-user shared public cache. | P0 |
| C04 | App classic ISR and fetch cache | Cross-replica reuse for supported cached entries; no false caching of dynamic requests. | P0 |
| C05 | App tag/path invalidation | Correct semantics including stale vs immediate behavior, on different replicas. | P0 |
| C06 | Cache Components and remote cache | Correct cached stream replay, tags, expiry and invalidation across processes. | P1 (target P0) |
| C07 | Hybrid router | Both routers work in a single build; no key/route collisions. | P0 |
| C08 | Codec fixtures | Each supported kind round-trips; buffers/maps/streams and corrupt/unknown entries handled. | P0 |
| C09 | Replica restart and scale-out | Compatible shared entries survive, no avoidable full cache reset. | P0 |
| C10 | Missed invalidation event / invalidation-write race | No invalidated entry becomes fresh within supported guarantees; document and test any narrower contract. | P1 |
| C11 | Concurrent expiry / lease-owner crash | Bounded duplicate generation and waiter duration for implemented coordination scope. | P1 |
| C12 | Backend disconnect/timeout/recovery | No unbounded requests; failure policy followed; lost writes not falsely acknowledged. | P0/P1 |
| C13 | Redis and S3 provider contracts | Tested topology/version behaves as required; S3 tests include MinIO, missing blobs and interrupted writes. | P1 |
| D01 | New and old release overlap | Assets available; browser Pages and App navigations recover or remain compatible per declared profile. | P0 |
| D02 | Old tabs, prefetch and Server Action POST | Retained release receives supported requests; expired release recovers safely; no automatic ambiguous POST replay. | P1 |
| D03 | Rollback | Previous image, assets, config and compatible cache selected; no destructive migration assumption. | P0/P1 |
| D04 | SIGTERM and slow streamed request | Draining respects grace and in-flight work, no premature termination under stated bounds. | P1 |
| D05 | New deployment with cache warming | Limited origin load; no cross-release contamination or stale writes. | P1 |
| N01 | Reverse-proxy protocol tests | RSC streaming, headers, redirects, cookies, images and Pages JSON function correctly. | P0 |
| N02 | Cross-user and variant leakage tests | No unauthorized or wrong HTML/RSC/image response across identities/variants. | P0 |
| N03 | Node / LB / cache primary failure | Healthy failure domains continue; recovery meets declared topology guarantees. | P1 |
| O01 | Reproducible benchmark and dashboard | Measured results with workload and environment; actionable metrics and runbooks. | P1 |

For provider portability, test a small explicit matrix instead of a Cartesian product: reference HAProxy/Valkey, NGINX/Valkey, HAProxy/Redis, HAProxy/Valkey/S3 reference, and an external MinIO profile (plus supported router/version fixtures). Run shared contracts for each adapter and full browser suites on reference and selected combinations. Record exact coverage and gaps.

## 13. Implementation roadmap

### Phase 0 — validate framework contracts (before major coding)

Read the current official Pages and App self-hosting guides, both cache API contracts, support policy and upstream examples. Inspect the installed Next.js implementation and tests when public docs are ambiguous. Create ADRs for version support, cache semantics, provider contracts, release routing and security. Compare existing community handlers and decide reuse vs implementation after checking licenses, compatibility, maintenance and tests. Run small experiments for Pages ISR, App ISR, Cache Components, build-time cache seeding, image handling and actual deployment request signals. Define measurable pass/fail criteria before selecting complex coordination.

### Phase 1 — minimal end-to-end reference (P0)

Build isolated router fixtures, native standalone images, Compose with HAProxy and Valkey, lossless incremental handler, cross-replica invalidation, browser navigation tests and basic diagnostics. Add Cache Components fixture and handler early. Add minimal Helm chart with external cache support, rolling update and rollback examples. Provide README quickstart and configuration docs. Demonstrate reuse, invalidation, scaling and privacy safety. Do not move to platform expansion with unresolved core correctness failures.

### Phase 2 — production release and storage alternatives (P1)

Finish Cache Components coverage and compatibility matrix. Add Redis compatibility, S3 blob abstraction and external MinIO/reference object storage profiles. Add NGINX integration, version-aware blue-green releases, asset retention, cache warming, safe rollback, bounded regeneration coordination, graceful shutdown, HA topology, security hardening, observability and failure tests. Deliver one entirely self-hosted CI/CD and registry example. Publish reproducible benchmarks and runbooks.

### Phase 3 — ecosystem and maintenance (P2)

Add other provider integrations where demand justifies maintenance, optional GitOps, provisioning and alternative orchestration. Improve performance only after measuring. Maintain the upstream compatibility CI matrix and publish known limitations/release migration notes. Investigate Next.js deployment adapter API only if native standalone integration cannot meet a validated requirement. Do not fork the framework without a separate decision and maintenance plan.

## 14. Decisions still required

The following are proposed choices, not approved implementation decisions. Codex should identify dependencies and recommend options with tradeoffs before locking them down.

| Decision | Initial direction |
| --- | --- |
| Project license | Apache-2.0 or MIT; review dependency and copied-code obligations. |
| Next.js/Node version pins | Latest patched supported 16.x and compatible Node LTS at coding time; evaluate 15.x. |
| Existing cache-handler reuse | Evaluate official sample, maintained libraries, their contracts, licenses and tests. Reuse where safe. |
| Cache consistency / generations | Authoritative shared tag metadata and guarded writes; validate supported hook lifecycle. |
| Regeneration coordination | Prefer supported or explicit app-level utility before undocumented framework hooks. |
| Cache backend HA | Select supported Valkey/Redis topology (e.g. Sentinel vs Cluster), document failover guarantees and client requirements. |
| S3 provider semantics | Choose required API subset and maintained reference server; test existing MinIO separately. |
| Release routing | Verify browser request signals by router and version; select safe cookie/header/asset routing and retirement policy. |
| Asset origin | Choose minimal portable origin/gateway and immutable publication strategy. |
| Packaging | pnpm/npm workspaces or similar; package publication optional after contract stability. |
| Provisioning | Existing clusters first; Ansible/K3s reference later in P1. |
| SLOs and sizing | Establish after repeatable benchmarks; workload and recovery goals depend on operator. |

## 15. Instructions for the next Codex session

Use this document as the requirements baseline. Do not treat proposed architecture, commands or provider support as implemented facts. Preserve the mandatory dual-router/hybrid requirement, the fully self-hosted OSS path, and the ability to reuse existing infrastructure.

First deliver a planning package rather than implement everything in one pass:

1. Inspect the repository if present; if empty, propose a minimal structure. Verify latest supported Next.js and Node.js releases, cache contracts and candidate dependency licenses. Record sources and versions.
2. Produce `docs/architecture/overview.md`, a requirement-to-test traceability matrix, ADRs for key decisions, and a prioritized backlog with acceptance criteria and dependencies. Identify what cannot be guaranteed via public Next.js hooks.
3. Propose a small, runnable first vertical slice: two or three replicas, HAProxy, Valkey, Pages ISR and classic App ISR (including on-demand invalidation), hybrid fixture, production build and automated proof of cache reuse. Plan Cache Components in the next immediate slice, not as optional scope.
4. Define provider interfaces and compatibility tests before adding secondary tools. Keep S3/MinIO integration independent of Valkey/Redis coordination and asset serving. Avoid a design that requires all services to be replaced.
5. Implement in small reviewable commits. After each slice run tests, report actual commands/results, update documentation and explicitly label unsupported combinations. If a necessary tool or service cannot be executed in the environment, state that rather than simulate a passing test.

Suggested initial Codex prompt:

> Read `PROJECT_SPEC.md` in full. Act as the lead engineer planning this open-source Next.js self-hosting reference stack. Review current upstream documentation and the repository, then create the architecture/ADR/test-matrix/backlog planning package described in section 15. Prioritize a minimal runnable vertical slice proving shared caching and invalidation for both Pages Router and App Router, including hybrid applications. Plan Cache Components and provider-neutral infrastructure with Valkey/Redis and S3-compatible storage (including existing MinIO). Use supported framework APIs and do not claim compatibility without real tests. Identify assumptions, risks, unresolved requirements and the concrete next implementation tasks. Do not build the entire platform in one pass.

## 16. References and prior art

Official references checked on 12 December 2026; these are living documents. Pin version-specific documentation/source when implementing. Community projects are prior art and candidates for reuse, not verified endorsements or tested dependencies.

- [R1] Next.js, App Router self-hosting: https://nextjs.org/docs/app/guides/self-hosting
- [R2] Next.js, Pages Router self-hosting: https://nextjs.org/docs/pages/guides/self-hosting
- [R3] Next.js, `cacheHandler`: https://nextjs.org/docs/app/api-reference/config/next-config-js/incrementalCacheHandlerPath
- [R4] Next.js, `cacheHandlers`: https://nextjs.org/docs/app/api-reference/config/next-config-js/cacheHandlers
- [R5] Next.js, `deploymentId`: https://nextjs.org/docs/app/api-reference/config/next-config-js/deploymentId
- [R6] Next.js, Pages ISR: https://nextjs.org/docs/pages/guides/incremental-static-regeneration
- [R7] Next.js, App ISR: https://nextjs.org/docs/app/guides/incremental-static-regeneration
- [R8] Next.js, standalone output: https://nextjs.org/docs/app/api-reference/config/next-config-js/output
- [R9] Next.js, official Redis cache-handler example: https://github.com/vercel/next.js/tree/canary/examples/cache-handler-redis
- [R10] Next.js, platform deployment and compatibility: https://nextjs.org/docs/app/guides/deploying-to-platforms
- [R11] Next.js, Cache Components: https://nextjs.org/docs/app/api-reference/config/next-config-js/cacheComponents
- [R12] MinIO community repository and maintenance notice: https://github.com/minio/minio
- [R13] Next.js support policy: https://nextjs.org/support-policy
- Community Kubernetes example: https://github.com/ezeparziale/nextjs-k8s
- Platformatic/Watt Kubernetes example: https://github.com/platformatic/k8s-watt-next-example
- Neshca shared cache: https://github.com/caching-tools/next-shared-cache
- ForteDigital cache handler: https://github.com/fortedigital/nextjs-cache-handler
- Next.js horizontal scaling community discussion: https://github.com/vercel/next.js/discussions/91824

**End of specification.**
