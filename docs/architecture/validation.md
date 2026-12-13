# Validation and traceability

All rows are unrun. The commands below describe a future harness. On 13 December 2026 this workspace contained no app or manifests. Local Node was 22.23.2, Compose 5.5.1 was installed, the Docker daemon was unreachable, Helm was absent from PATH and kubectl had no current context.

## Cache handler comparison

[Framework probes](https://github.com/saeed-mosavat/next-infra/issues/2) establish the baseline. Use the same production fixture source, framework and runtime pins, dataset, replica count and workload. Rebuild only where integration requires it. Record configuration differences, backend versions and any patches. Use fresh namespaces and separate cold and warm runs.

| Candidate | Role | Key question |
|---|---|---|
| Native Next.js | Control | Does the runtime-only path actually expose independent generation on B? |
| Official Redis example | Reference | Can invalidation interleave with entry publication and tag indexing? |
| ForteDigital | Incremental reuse candidate | Can a late replica replace current content with its build seed? |
| Minimal experimental adapter | Comparison | Which gaps can public hooks close without application changes? |

Start with C01, C04, C05, C10 and C12 probes. Expand to the applicable [release gates](#requirement-matrix) before adoption. Evaluate C06 independently for plural handlers. Record pass, fail, unsupported or unrun per candidate and case. Native caching establishes expected behavior for a single replica. Cross-replica reuse is measured separately.

Reject candidates for any claimed scope where required correctness or privacy tests fail. Among qualifying options compare latency percentiles, origin calls, memory, configuration changes, maintenance history, upgrade work and licensing obligations. Report the evidence and recommend reuse, adaptation or implementation per cache family. A failed trial with a reproducible counterexample is a useful result.

## Local procedure

1. Check node --version, docker version and docker compose version. Pin the toolchain. Build each fixture once with next build and standalone output. Copy public and .next/static or verify published assets. Boot a clean Compose project per run using docker compose up -d --wait with the future project file. Keep direct A/B/C ports on loopback or inside the test network. Route browsers through HAProxy.
2. Assign an unpredictable run namespace. Record release, replica, source revision, origin invocation number and separate render count in test-only evidence. Disable unrelated prefetch during count assertions. Count build-time calls separately. Use the same image and data with native caching as a control. If B also hits locally on the control, choose a fresh runtime path.
3. Request an unseen path on A, await the observable cache commit, then request on B with a fresh client. Require distinct replica IDs, matching payload and no extra render or upstream call for the corresponding cache family. For fetch-only reuse, force a new outer render. Reverse A and B. Repeat after adding C.
4. Advance origin revision without clearing the cache. Invoke the router-specific operation on B. Record dispatch, commit, HTTP completion and first eligible A lookup independently. For immediate expiry require the new revision. For stale-while-revalidate allow stale under the profile and require convergence by a predeclared deadline. Use barriers and bounded polling, never fixed sleeps.
5. Freeze A after reading revision 1. Publish revision 2 and invalidate via B. Resume A once successfully and once with a render error. Probe C, then restart it with an old build seed. A single obsolete fresh read fails the strong contract. Repeat with missed notifications and the backend write interrupted. Preserve redacted events and a minimized reproduction.
6. Run browser and proxy cases below. Tear down only the isolated run. Collect traces before cleanup. Never flush a shared backend.

### D01–D03 browser continuity in P0

Run against Compose and an existing Kubernetes cluster. Open release A in one tab, prefetch a route, activate B and open a second tab in the same browser context. Use distinct build markers and per-release mutation counters. Require new visits to reach B and requests with supported A signals to reach A. A reload onto B cannot count as successful A routing. Verify Pages JSON, App navigation, prefetch, chunks and hydrated actions. Repeat after reversing the switch with B tabs open.

Exercise missing, unknown, conflicting and expired identifiers, including a JavaScript-disabled form. Record the selected backend and side effects under the agreed recovery policy. Simulate a lost POST response and verify no proxy replay. Check invalidation from the retained release against the active release. Activate A → B → C → D within one hour. Assert D is active, B and C remain routable and A is retired despite its age. Verify A assets remain available through their independent retention window. Separately test the one-hour boundary without count pressure using a controlled clock or shortened test settings. Never delete assets still referenced by live releases.

Scale the retained pools independently under load. Check that active capacity stays unchanged. Interrupt a map update and restart HAProxy. Verify the last valid routing state can be restored without misrouting requests. For expired tabs, require bounded navigation recovery and explicit action failure without replay. Check unsaved form behavior and document potential loss. Also run the original rolling baseline separately.

### Native image caching

Run N01 and N02 on production Pages, App and hybrid fixtures through the proxy and directly. Use a counted image source and a fresh client. In shared mode, warm a supported variant on A, observe its IMAGE commit and require a shared hit on B with identical bytes and no additional source fetch. Repeat after restarting B. Check both Valkey-only and hybrid storage, including expiry, missing objects and oversized entries. In local mode verify no IMAGE handler calls while shared page reuse still passes.

Vary source, allowed width, quality and Accept independently. Assert MIME, decoded dimensions, ETag and conditional request behavior against the native control. Give two live releases different image bytes at the same path. Verify each response against its release through activation and rollback. Record ambiguous routing separately from cache-key isolation. Only claim shared support for passing combinations.

### Release cache lifecycle

**D03** — Use identical route and fetch keys with different output shapes in releases A and B. Prove independent generation and same-release reuse. Update shared data through retained A and invalidate. Verify both releases respect the requested semantics while retaining their own output shapes. Repeat from B and roll back to A. Check that the same names in another environment remain untouched.

Retire A under a controlled clock. Verify no retirement cleanup before grace expires. Reactivate A before an already queued cleanup runs and require it to skip A. Retire A again, wait a full grace period, then verify automatic cleanup is repeatable and leaves B, shared invalidation state, live blobs, static assets and rollback artifacts intact. Roll back after cleanup and require a clean regeneration from current data.

**D05 (P1)** — Pause an allowlisted preactivation warm request after its origin read. Change the data and immediately invalidate through the active release. Resume warming and activate the candidate. Verify no obsolete result becomes fresh, including outer page output. Check concurrency against the configured cap and prove private and unlisted routes receive no warming requests. If a route cannot meet the race test, keep warming disabled for it.

### C10 tag history and delayed publication

Cache an entry tagged with two independent tags. Disconnect replica B, invalidate one tag on A, then reconnect B without delivering events. Require B to enforce the correct freshness policy on its first eligible lookup. Repeat with immediate expiry followed by a stale-while-revalidate request before B reconnects. An already expired entry must stay ineligible. Verify an unrelated tag remains usable.

In an isolated test namespace, remove a generation record while retaining an old value. Check that the reader cannot mistake lost history for an initial generation, including after repopulation. Force capacity pressure and verify that metadata remains protected or affected entries become unusable. Refuse to acknowledge a failed invalidation. Repeat with inline values and object references.

Run both late-writer schedules from the local procedure. Record whether each handler can observe the relevant generations before work begins and check them atomically at publication. Report this separately from read-side freshness.

### C12 recovery experiment

Cache a public price of $100 on A and confirm reuse on B. Disconnect Valkey without clearing it. Change the origin price to $80 and attempt immediate invalidation on B. Record the HTTP result separately from the commit evidence. Require an observable failure or unknown outcome if the commit cannot be confirmed. Under concurrent reads, check declared retry, wait and regeneration limits and verify no independent local fallback.

Restore connectivity with the old entry intact. Verify automatic reconnection. No replica may serve $100 on a new eligible lookup. Confirm that A can publish $80 and B can reuse it.

**Partial disconnect.** Repeat with only B disconnected. Record what A can observe when B cannot commit, the stale reads and recovery interval, and the diagnostic outcome on B. Under [ADR 0006](../adr/0006-cache-outages.md), document undetectable edits as unsupported for strict freshness. Require the healthy post-commit guarantee separately.

In P1, repeat C11 and C12 with active, retained and incoming replicas at different scales. Measure simultaneous origin calls and aggregate waits. Record what the toolkit can bound before deciding whether to introduce a deployment-wide origin budget.

### Sentinel promotion and recovery

In the designated HA lab, run C12 and N03 with persistence enabled. Seed both inline and object-backed entries for two releases. Delay replication while keeping the primary reachable. Invalidate immediately and record the commit receipt outside Valkey. Verify authoritative lookups use the primary even while replicas lag. Trigger primary loss before the update reaches the promotion candidate. Confirm whether the promoted node actually lacks the invalidation. If the write was refused or replicated, record that outcome and repeat the loss case under controlled conditions.

Probe every app replica continuously, including one that missed the switch and one joining after it. Record any stale response, the detection interval and the first safe read. Require quarantine of suspect entries, bounded regeneration from current data and rejection of delayed writes from before recovery. Rejoin the former primary and restart a client. Neither may reintroduce obsolete entries. Verify restored cross-replica reuse and unaffected application isolation. Record any period where safety could not be established.

Repeat after restoring an older persistent snapshot. Separately test a standalone cold start with persistence disabled. Report recovery times, peak origin load and lost acknowledgments per profile.

## Hybrid storage and isolation

For C13 in P0, first deploy with Valkey alone, no S3 credentials and no object endpoint. Verify no object requests, cross-replica reuse, invalidation and inline size limits. Use the same application code for hybrid mode.

In hybrid mode, seed both inline and object entries. Disconnect only object storage. Verify healthy inline hits, bounded regeneration of public content and continued invalidation. Check that failed uploads publish no new references and large values never spill into Valkey. Change the origin and invalidate the object entry during the outage. Restore storage with the original object intact. Verify automatic recovery, no revival of invalidated content and cross-replica reuse of a fresh upload.

Exercise [shared and separate storage endpoints](object-storage.md#qualification-experiment) with role-specific credentials. Pin Valkey and the S3 candidate, starting with Garage. Run with no placement settings or prompts. For each supported kind, test complete payloads just below, at and above each built-in size boundary. Verify that hard limits hold for every kind, including safe handling of oversized entries. Verify placement, byte-for-byte replay on another replica, expiry and tag invalidation. Measure encoded size, latency, memory and object requests. Use these measurements to select and document the default boundaries and behavior at equality.

Interrupt upload, invalidate during upload, fail pointer publication, and race two writers. Require a verified blob before exposing a pointer. Missing or corrupt blobs must produce controlled misses. Overlap reads with cleanup and verify that abandoned uploads are reclaimed after the grace window without deleting live objects or retained assets.

Use identical keys, paths and tags across two apps, two environments, two releases and two schemas on shared services. Change one value, invalidate and clean up one scope. Verify unrelated scopes remain intact, intended cross-release invalidation works and credentials cannot read or delete another application's data. Exercise capacity pressure and record the impact on neighbors.

For the P0 external S3 path, supply pre-existing buckets and scoped credentials. Check TLS trust, endpoint reachability, signing, permissions and required operations per role. Exercise a denied operation and verify actionable diagnostics without secrets. Compare bucket settings, policies, unrelated objects and credentials before installation and after teardown. Require no changes to operator-managed resources outside the toolkit’s assigned data.

Try the same suite on pinned Redis with the same provider. Publish compatibility only on success. Record deferred cases. Complete the external MinIO contract and remaining provider qualification in P1.

## Scaling and rollout capacity

Extend W03 and C09 on Kubernetes in P0. Scale a fixed deployment from three to eight replicas across three equally eligible hosts. With a one-pod skew limit and sufficient resources, expect 3/3/2 in any order. Verify actual placement, shared cache hits on new replicas and unchanged proxy, Valkey and object storage counts. Constrain one host and verify warnings reflect the selected spread policy.

Exercise CPU-based HPA under rising and falling load. Record desired and ready replicas, configured bounds and stabilization time. Reapply the chart during autoscaling and verify it does not reset replica counts. Test missing CPU requests and missing metrics. Verify explicit resource overrides in rendered manifests and planner totals. Publish workload and measurements behind each preset before recommending it.

Plan a switch with eight active replicas, two retained pools of two and eight incoming replicas. If all overlap, the plan must show 20 application replicas before additional surge or draining capacity. Test with capacity for only 16, then with enough aggregate CPU but insufficient capacity on eligible nodes. Verify pre-deployment warnings and compare the estimated peak with observed scheduling. Repeat with a constrained shared-service connection budget. In P1 repeat under node loss for N03.

## Real infrastructure procedure

Use local Kubernetes for chart and routing checks before allocating servers. At the functional release milestone, repeat D01–D03 and W03 on a disposable multi-host development cluster. At HA qualification, run N03 and O01 with an external load generator. These runs can use separate sessions on the same lab design.

Accept an existing inventory or provision temporary VPS instances. Configure hosts with Ansible. Evaluate OpenTofu for the optional creation step. Record the run ID, owned resources, expected cost and teardown deadline. Fault automation must refuse targets outside an explicitly designated test environment. Test this refusal before injecting faults.

Start with an existing cluster. Verify context and namespace, RBAC, network policy enforcement and storage ownership. Render and validate Helm values, dry-run server-side, then deploy immutable digests. Verify actual placement with kubectl get pods -o wide and endpoints, not replica counts alone. Local kind results cannot establish physical host redundancy.

For HA use three independent hosts with [three K3s servers and embedded etcd](https://docs.k3s.io/datastore/ha-embedded) or equivalent quorum, three distributed app replicas, two ingress instances behind a redundant entry point, an HA asset origin and a separate load generator. The reference Valkey HA topology has one primary, two replicas and three Sentinel voters spread across hosts. Check spare capacity, persistent storage domains, backups and restoration on an isolated target before faults.

Run a continuous external TLS workload with old and new browser sessions, counted mutations and streamed responses. Establish a no-fault baseline. Roll v1 → v2 → v1 while recording endpoints, image digests, asset hashes, drain events and mutation receipts. Then isolate one fault at a time in the lab. Automate replica termination, node drain, sudden host loss, proxy restart during a release switch, cache disconnection, primary loss, network latency, packet loss, replica partition and storage interruption. Interrupt a deployment before activation and verify the previous release remains usable. Repeat rapid releases, old-tab actions and rollback under load. Restore quorum and baseline between experiments. A voluntary drain cannot establish sudden-loss behavior.

Record last good response, detection, first sustained recovery, lost acknowledged operations, stale reads and origin load. Compare against agreed recovery time and data-loss budgets. If invalidation history is uncertain, block strict traffic until reconciliation or a verified clean namespace. Restore manifests, credentials and assets separately from disposable cache. Stop on isolation failure, unexpected mutation or loss of safe quorum. Never inject faults into a live user cluster.

After success, failure or interruption, collect redacted evidence and reverse injected faults. Automatically tear down disposable resources owned by the run, preserve existing infrastructure and verify that no billable lab resources remain. Report any leftovers with their owner and cleanup instructions.

## Release history and restoration

Extend D03 in P0. Read history from a clean CLI host after clearing the isolated test cache and restarting application pods. Verify identifiers, timestamps, state, references and eligibility against the orchestrator and persistent manifests. Roll back to a scaled-down retained target and verify restored capacity before traffic switches.

Retire a release and advance the test clock to day eight with fewer than ten newer releases. Remove its served assets and runtime cache. Restore matching assets from the rollback artifacts, verify checksums and recreate the original image by digest. Check navigation and fresh data after the switch. Repeat with missing artifacts, invalid configuration and incompatible dependencies. Require a clear eligibility failure and unchanged routing.

Exercise the count and age limits independently with eleven releases and with a release older than 30 days. Protect live references. Declining confirmation or running unattended without explicit approval must leave the deployment untouched. Verify authorized `--yes` still enforces target checks. Never reverse application data changes.

## Acceptance checks for release operations

- **W03, W07** — Replace the CI runner mid-deployment. Recover from the recorded state and observed routes. Introduce a conflicting manual edit and require explicit resolution in CI. Repeat with HPA scaling and confirm it creates no false conflict.
- **W07, N03** — Interrupt a routing update on one of two proxies. Prove the lagging proxy receives no traffic until synchronized. If isolation cannot be verified, require an incomplete result. Reject replay of an older revision.
- **W02, W03** — Detach a managed service and reconnect it as external. Uninstall twice. Verify only application resources disappear and that a separate destruction plan refuses external or still-referenced dependencies.
- **W01, W10, W11** — In P0 run documented noninteractive workflows from a clean environment without an agent. Check JSON against the published schema, compare success and failure codes, verify redaction on both output streams and require missing approvals to stop changes. In P1 repeat through skills and confirm identical permission boundaries.

- **W03, W06, W07** — In a [CI-only environment](../adr/0003-deployment-workflow.md#deployment-authority), verify the pipeline can deploy and roll back. Verify a developer with read access can preview changes but cannot deploy or roll back through the CLI or directly through infrastructure APIs. Confirm an explicitly authorized operator can deploy in a separate environment without gaining access to the first.

- **D02, D03, W07** — Stop the CLI and delay scheduled cleanup past routing expiry. Verify expired requests follow the recovery policy. Compare a read-only preview with the scheduled run. Interrupt maintenance and retry manually while reactivating a release. Verify live references and external resources survive. Check the default Kubernetes schedule and verify that selecting an external scheduler disables it.
- **D03, W06** — Revoke a retained release. Verify routing stops immediately, the denial survives restart, confirmed rollback fails and history preserves the event. Compare with an eligible retired target. For an active release, test a validated replacement, a failed replacement and explicit emergency shutdown. Require an explicit choice, no automatic fallback and no reuse of a revoked identity.
- **D03, W09** — Rotate an application secret externally between releases. Restore the original reference with the current value and verify no historical value is stored. Remove the reference and separately fail a smoke test. Both must prevent activation.
- **D03, W03** — Run day-eight restoration using a persistent volume without S3 credentials, then S3 release storage with Valkey-only runtime caching. Confirm only the release tooling and asset origin use S3 in the latter case.
- **W01, W08** — Compare a named profile with equivalent explicit settings. Override one storage role and verify unrelated roles and credentials stay unchanged. Compare wizard, handwritten and unattended plans.
- **W03, W10** — Exercise an allowed installation exception with and without acknowledgement. Verify the preview and `doctor` report the check, reason and expiry and that production qualification fails. Advance past expiry and require revalidation. Verify temporary acknowledgements never carry over to CI. Attempt to bypass each mandatory safeguard and require rejection.
- **W08, D03, C08** — Migrate older YAML and chart values, verify rollback using an older supported manifest and confirm an unknown cache envelope yields a measured miss. Compare migration preview with the applied diff. Verify a failed migration, a missing decision in CI and a routine deployment each leave source files untouched. In P1 compare agent-guided and direct CLI results on identical inputs. Publish migration instructions and the tested handler matrix.

## Application image acceptance

In P0, build one release locally with the reference Dockerfile and another with a team-owned Dockerfile in CI. Deploy a prebuilt digest from an existing OCI registry without source access. Verify each release keeps its digest through scaling, restarts and rollback. Run the local demo without external registry credentials.

Check that an unavailable digest, missing required assets and a failed smoke test each stop activation. Record preflight, pull, startup, readiness and smoke timings separately. Confirm routine deployment does not launch the browser or distributed failure suites. Run those separately against the reference fixtures in toolkit CI.

In P1, repeat the immutable release workflow using an automatically provisioned self-hosted registry and a dedicated remote builder.

## Configuration and secret handling

Run W08–W09 with synthetic sentinel values. Inspect successful and failed previews, logs, manifests intended for version control, CI output and release history for leaks. Verify a missing required variable or unresolved required secret stops deployment before any mutations. Errors should name the affected setting without revealing its value.

Exercise ignored local environment files, process variables, Kubernetes Secrets and a secret supplied through an existing Kubernetes integration. Confirm application settings remain under team control. Provision two independent installations, compare secret identities without logging values and repeat each deployment. Verify unique credentials across installations, stable credentials after reruns and no changes to external credentials. Exercise explicit rotation separately.

## Ingress and TLS

**P0 (N01, N02 and D01–D03)** — Compare local HTTP, HAProxy terminating TLS with a supplied certificate and an existing TLS ingress forwarding to internal HAProxy. Verify the public hostname and scheme, redirect targets, secure cookies, Server Action origin checks, old-tab routing and receipt of the first streaming chunk before the origin finishes. Confirm dynamic HTML and RSC responses never cross users. Check immutable asset headers. Test both trusted and untrusted forwarding inputs.

Verify diagnostic output for correct DNS, an unresolved name, an unreachable endpoint and a mismatched certificate without any DNS changes. Exercise configured body and rate limits on both sides of their boundaries. Test uploads, slow streams, long requests and interrupted POSTs without automatic replay. Record effective limits at both hops. Repeat the routing suite before claiming compatibility for an external HAProxy configuration.

**P1 (N03)** — Exercise certificate issuance and renewal with a staging issuer and an internal CA. Confirm clients see the renewed certificate. Verify HAProxy placement on separate nodes, then interrupt one proxy and one entry point separately under continuous traffic. Measure failures, recovery, release routing and duplicate mutations.

## Observability and privacy

P0 must run with monitoring absent. Check structured application integration and deployment logs. Compare hit, miss and error counters against counted fixture traffic across two replicas. Trigger a cache outage and a failed activation. Verify doctor, status and releases show health and actionable diagnostics, distinguish unavailable metrics from zero, and suppress private test identifiers on public responses. Inspect outbound traffic with monitoring disabled and enabled. Require no automatic maintainer analytics or crash reports. Verify a redacted diagnostic report can be inspected locally before voluntary sharing.

P1 O01 must exercise both an existing monitoring endpoint and the optional self-hosted profile. Import dashboards for application performance, cache behavior, regeneration and invalidation, Valkey, object storage, HAProxy, Kubernetes, release skew and image optimization. Compare dashboard values to fixture evidence. Trace a request and correlate redacted logs. Stop the collector and verify bounded queues and continued request handling.

Trigger and resolve alerts for elevated 5xx, backend disconnection, failed invalidation, excess regeneration, memory pressure, object failures, replica shortfall, impending certificate expiry and failed activation. Route alerts to an isolated test receiver. Verify configurable thresholds and no automatic rollback. Check synthetic secrets, payloads, raw keys and user identifiers never appear in exported data. Vary URLs and tags to check label cardinality.

## Documentation and discoverability

For W11, start at the landing page on desktop and mobile. Reach Getting started in one action. Follow the [five core sections](delivery.md#public-documentation-plan) using consistent navigation, visible current-page state, page outlines and direct links to headings. Test keyboard navigation and focus visibility. Search titles, body text and identifiers. Verify representative queries such as `rollback`, `cacheHandler` and `Valkey` lead to the relevant section. Provide a useful empty result state. Search must work without an external account or hosted search service.

Check internal links and anchors. Run quickstart steps and runnable examples against the release candidate from a clean environment. Compare the API reference against shipped commands, configuration schema and exports. Keep illustrative snippets clearly labeled. Confirm public pages make no unsupported compatibility claims.

## Additional workflow tests

These workflow checks supplement the original 22 gates. The issue columns identify evidence owners across phases. See the [delivery order](backlog.md) for all blockers and the publication checks above for requirements beyond these IDs.

| ID | Scenario | Pass condition | Evidence issues |
|---|---|---|---|
| W01 | Wizard and handwritten configuration | Equivalent inputs yield equivalent plans against the same environment. CI can repeat the plan without prompts. Secrets stay out of generated files and output. | [#6](https://github.com/saeed-mosavat/next-infra/issues/6), [#28](https://github.com/saeed-mosavat/next-infra/issues/28) |
| W02 | Local installation | Detect missing prerequisites before changes. Apply a valid plan twice without duplicating resources. | [#6](https://github.com/saeed-mosavat/next-infra/issues/6), [#30](https://github.com/saeed-mosavat/next-infra/issues/30) |
| W03 | Existing cluster | Compare application source before and after onboarding. Only configuration, dependencies and deployment files may change. Deploy the same image from each repository layout. Confirm equivalent behavior and no changes to external services during release or rollback. | [#8](https://github.com/saeed-mosavat/next-infra/issues/8), [#27](https://github.com/saeed-mosavat/next-infra/issues/27), [#28](https://github.com/saeed-mosavat/next-infra/issues/28), [#30](https://github.com/saeed-mosavat/next-infra/issues/30), [#40](https://github.com/saeed-mosavat/next-infra/issues/40), [#23](https://github.com/saeed-mosavat/next-infra/issues/23) |
| W04 | Fresh servers | Provision the lab with one external dependency. Repeat provisioning without replacing healthy resources. Deploy and roll back the app without invoking server setup. | [#12](https://github.com/saeed-mosavat/next-infra/issues/12) |
| W05 | P0 capacity and activation | Prove a shortfall blocks deployment with remedies. Override capacity only, then inject a missing asset, failed readiness check and failed custom smoke test in separate runs. Require no switch and no early retirement. Verify built-in checks work without custom endpoints. | [#29](https://github.com/saeed-mosavat/next-infra/issues/29), [#40](https://github.com/saeed-mosavat/next-infra/issues/40) |
| W06 | P0 operator rollback | Inject persistent 5xx responses after activation. Require visible failure with no automatic release switch. Request rollback, reject an invalid target, then verify D03 with a valid target. Check that application data is unchanged by rollback. | [#29](https://github.com/saeed-mosavat/next-infra/issues/29), [#31](https://github.com/saeed-mosavat/next-infra/issues/31) |
| W07 | P0 concurrent operations | Race two pipelines and a rollback for one app/environment. Require one writer. Interrupt before and after activation, reconcile observed traffic and prevent a stale worker from publishing. Verify an unrelated environment and another app can proceed. | [#28](https://github.com/saeed-mosavat/next-infra/issues/28), [#29](https://github.com/saeed-mosavat/next-infra/issues/29), [#30](https://github.com/saeed-mosavat/next-infra/issues/30), [#37](https://github.com/saeed-mosavat/next-infra/issues/37) |
| W08 | P0 configuration | Validate base-only and overridden settings. Preview the winning source for each override and verify the applied settings match the redacted preview. Missing required inputs stop the plan. | [#6](https://github.com/saeed-mosavat/next-infra/issues/6), [#28](https://github.com/saeed-mosavat/next-infra/issues/28), [#35](https://github.com/saeed-mosavat/next-infra/issues/35) |
| W09 | P0 secret handling | Exercise supported sources, redaction on success and failure, repeat provisioning and explicit rotation. Preserve external credentials. | [#6](https://github.com/saeed-mosavat/next-infra/issues/6), [#27](https://github.com/saeed-mosavat/next-infra/issues/27), [#30](https://github.com/saeed-mosavat/next-infra/issues/30), [#31](https://github.com/saeed-mosavat/next-infra/issues/31), [#12](https://github.com/saeed-mosavat/next-infra/issues/12) |
| W10 | P0 observability | Run [diagnostics and privacy tests](#observability-and-privacy) with no monitoring services. Verify counts, redaction and no maintainer telemetry. | [#3](https://github.com/saeed-mosavat/next-infra/issues/3), [#6](https://github.com/saeed-mosavat/next-infra/issues/6), [#8](https://github.com/saeed-mosavat/next-infra/issues/8), [#27](https://github.com/saeed-mosavat/next-infra/issues/27), [#36](https://github.com/saeed-mosavat/next-infra/issues/36) |
| W11 | P0 public documentation | Verify the landing page, five core sections, search, navigation, runnable examples and reference accuracy. | [#16](https://github.com/saeed-mosavat/next-infra/issues/16), [#20](https://github.com/saeed-mosavat/next-infra/issues/20), [#8](https://github.com/saeed-mosavat/next-infra/issues/8) |

## CI and cluster checks

| Gate | Evidence |
|---|---|
| W01, W03 | Run equivalent GitHub Actions and GitLab CI workflows against the same fixture in isolated environments. Compare proposed changes and deployed digests with the portable shell workflow. Start from a clean runner using the pinned toolkit image. |
| W03, W10 | Exercise selected kubeconfig contexts, in-cluster identity and an existing OIDC integration. Verify inspector previews cannot mutate resources, deployers cannot change shared infrastructure, and maintenance cannot clean another application. Check the administrator's ownership limits and redacted diagnostics for denied actions. |
| W03, W05 | Exercise kind and existing K3s. Record tested versions and discovery results. Check missing or unavailable metrics, storage, ingress and network policy enforcement. Qualify dependency charts against [ADR 0031](../adr/0031-deployment-engine.md#dependency-charts) and document gaps. |
| W05, W07–W10 | Save a plan, replace the runner and apply with an authorized identity. Independently change the target, configuration, digest, state revision, permissions and available capacity. Require incompatible changes to stop before mutation and leave the plan intact. Repeat with permitted HPA drift and compare the unattended path. Inspect saved artifacts for secret values. |
| W04, N03, O01 | In P1 provision and qualify the K3s reference on independent hosts. Reproduce the release with the selected self-hosted open-source CI system and mirrored dependencies. |

## Trust and support checks

| Stage and owner | Acceptance evidence |
|---|---|
| P0 · #2, #21, #26 | Recheck upstream support, publish exact tested pins and verify staged image digests, registry integrity, checksums, provenance and SBOMs. Compare two profile inventories. Exercise tested, unqualified and prohibited version overrides. Confirm no automatic upgrade. |
| P0 · #28 | Approve a digest separately from the immutable plan. Substitute the plan and its adjacent checksum together, omit approval and replay a stale plan. Require rejection before mutation. Verify fresh reviewed and direct unattended operations independently. |
| P0 · #3, #6, #8 | Exercise W10 with diagnostics offline. Require no maintainer analytics or automatic uploads. Inspect a synthetic report for secret and payload leaks. |
| P1 · #32, #38 | Mirror a profile, verify contents, then install and deploy with internet access disabled. Separately omit an artifact and corrupt another. Identify the missing or invalid dependency before changes. Include operator-supplied application dependencies in the rehearsal. |
| P1 · #33 | Verify trusted signatures offline for staged toolkit artifacts and operator-signed application images and manifests. Test tampering, an unknown identity, optional and required enforcement and strict plan verification. A valid signature over an unapproved digest must fail. |
| Each qualification · #11, #19, #21 | Record exact support status and removal policy. For a provider, document each [admission criterion](../adr/0036-provider-admission.md), exercise failure and restore and demonstrate an unrelated installation without that provider. Keep unsupported combinations out of production claims. |

## Toolkit publication and recovery

These checks supplement the existing gates. Use staged artifacts for qualification before approving publication.

| Stage | Evidence required |
|---|---|
| P0 · 0.x adoption | Install the CLI and runtime packages in a clean external app. Pin the CLI in CI, pull the chart and toolkit images from a test OCI registry and check that all carry the same toolkit version. Record third-party pins separately. |
| P0 · W03, W07 | Connect two independent applications to shared infrastructure. Deploy, roll back and remove a temporary environment for one. Verify the other application's routes, credentials, history and cache remain isolated. Repeat the single-file path. |
| P0 · D03 | Export metadata for active, retired and revoked releases. Verify configuration references, artifact locations and revocation history are present and secret values are absent. |
| P1 · W03, N03 | Upgrade the CLI and deploy an application without changing service versions. Preview a separate managed upgrade. Test missing backup, incompatible target, declined approval and a failed intermediate health check. Rehearse recovery and verify external services are untouched. |
| P1 · D03, N03 | Create and verify a backup using an existing scheduler. Detect corruption. Preview and restore on an isolated replacement cluster with registry and secret prerequisites supplied separately. Verify history, assets, rollback eligibility, revocation and cold cache recovery against declared budgets. |
| P1 · 1.0.0 | Require evidence for all mandatory P0 and P1 checks, including C06, C10–C13, D01–D05, N03, O01, security qualification without exceptions, the upgrade and restore drills above and clean runs of the published installation and deployment guides. Withhold approval if evidence is missing. |

## Requirement matrix

P0 = functional release. P1 = production release. The phase column is the required gate, even where an earlier experiment is recommended.

| ID | Spec §§ | Phase | Test and pass condition | Evidence issues |
|---|---|---|---|---|
| C01 | 6–7 | P0 | A→B Pages HTML and client JSON agree with one runtime generation. Repeat after timed expiry and across valid fallback modes. | [#3](https://github.com/saeed-mosavat/next-infra/issues/3) |
| C02 | 6–7 | P0 | res.revalidate on B updates the correct A path and JSON. Check rewritten paths and failure receipts separately. | [#3](https://github.com/saeed-mosavat/next-infra/issues/3) |
| C03 | 6,9 | P0 | Alternate two identities and anonymous requests through SSR, preview and API routes. No private markers in another response or shared entry. | [#3](https://github.com/saeed-mosavat/next-infra/issues/3) |
| C04 | 6–7 | P0 | Isolate App route, route handler and fetch reuse with separate counters. Dynamic and no-store reads remain dynamic. | [#3](https://github.com/saeed-mosavat/next-infra/issues/3) |
| C05 | 6–7 | P0 | Exercise path, tag max, expire zero and Server Action updateTag separately. Check affected and untouched entries and same-action read after write. | [#3](https://github.com/saeed-mosavat/next-infra/issues/3) |
| C06 | 6–7 | P1, target P0 | Default and remote replay identical streams to two readers. Cover pending rejection, soft tags, cacheLife, dynamic holes, private exclusion and a separate hybrid build probe. | [#5](https://github.com/saeed-mosavat/next-infra/issues/5) |
| C07 | 6 | P0 | Repeat Pages and App assertions within a single hybrid build. Exercise basePath, locales where supported, redirects, rewrites, dynamic routes, 404/500, history and prefetch. | [#3](https://github.com/saeed-mosavat/next-infra/issues/3) |
| C08 | 7 | P0 | Round-trip every observed kind and metadata. Truncation, oversized payload, unknown schema and malformed bytes cause bounded misses. | [#3](https://github.com/saeed-mosavat/next-infra/issues/3), [#35](https://github.com/saeed-mosavat/next-infra/issues/35) |
| C09 | 7–8 | P0 | New C reuses current data. Old build seed cannot overwrite it. Check empty primary and seeded paths independently. | [#3](https://github.com/saeed-mosavat/next-infra/issues/3), [#40](https://github.com/saeed-mosavat/next-infra/issues/40) |
| C10 | 7 | P1, probe first | Run both late-writer schedules above, old-release edits, lost notifications, tag-index interleaving and metadata eviction. Publish exact unsupported boundaries. | [#2](https://github.com/saeed-mosavat/next-infra/issues/2), [#9](https://github.com/saeed-mosavat/next-infra/issues/9) |
| C11 | 7 | P1 | Burst one hot key, kill owner and delay old commit. Check declared generation and wait ceilings, fencing and owner-only release. | [#9](https://github.com/saeed-mosavat/next-infra/issues/9) |
| C12 | 7,9 | P0/P1 | Disconnect, delay and restore primary. Assert finite waits and origin load, no claimed invalidation without a verified commit, no liveness restart storm. Repeat across Sentinel promotion and snapshot restore in P1. | [#2](https://github.com/saeed-mosavat/next-infra/issues/2), [#3](https://github.com/saeed-mosavat/next-infra/issues/3), [#9](https://github.com/saeed-mosavat/next-infra/issues/9), [#13](https://github.com/saeed-mosavat/next-infra/issues/13) |
| C13 | 5,7 | P0/P1 | P0 requires Valkey-only and hybrid modes, object outage recovery and shared-service isolation. Redis is conditional. P1 extends coverage to existing MinIO and remaining Redis qualification. | [#15](https://github.com/saeed-mosavat/next-infra/issues/15), [#19](https://github.com/saeed-mosavat/next-infra/issues/19), [#11](https://github.com/saeed-mosavat/next-infra/issues/11) |
| D01 | 8 | P0 | Roll two digests under load. Capture Pages JSON, Flight and chunk signals. Zero missing retained assets, reload loops or unexpected 5xx in the bounded normal workload. | [#4](https://github.com/saeed-mosavat/next-infra/issues/4), [#29](https://github.com/saeed-mosavat/next-infra/issues/29), [#10](https://github.com/saeed-mosavat/next-infra/issues/10) |
| D02 | 8–9 | P0 (ADR 0002) | Two tabs, conflicting and absent hints, expired releases, JS-disabled forms and hydrated actions. Verify intended release or explicit recovery and exactly zero unintended side effects. | [#4](https://github.com/saeed-mosavat/next-infra/issues/4), [#29](https://github.com/saeed-mosavat/next-infra/issues/29), [#31](https://github.com/saeed-mosavat/next-infra/issues/31) |
| D03 | 8 | P0/P1 | On operator request, roll back matching image, configuration and assets. Recheck invalidations made while newer release was active. | [#4](https://github.com/saeed-mosavat/next-infra/issues/4), [#18](https://github.com/saeed-mosavat/next-infra/issues/18), [#29](https://github.com/saeed-mosavat/next-infra/issues/29), [#31](https://github.com/saeed-mosavat/next-infra/issues/31), [#10](https://github.com/saeed-mosavat/next-infra/issues/10), [#24](https://github.com/saeed-mosavat/next-infra/issues/24), [#34](https://github.com/saeed-mosavat/next-infra/issues/34) |
| D04 | 8–9 | P1 | Terminate during slow stream and after work. Check admission stops and completion within grace. Record over-budget behavior. | [#10](https://github.com/saeed-mosavat/next-infra/issues/10) |
| D05 | 8 | P1 | Warm allowlisted public routes under a load cap while invalidating. No private or stale writes. | [#10](https://github.com/saeed-mosavat/next-infra/issues/10) |
| N01 | 6,9 | P0 | Compare direct and proxy HTTP/1.1 and configured HTTP/2. First shell arrives before barrier release. Check cookies, redirects, origins, JSON, RSC and image MIME. | [#3](https://github.com/saeed-mosavat/next-infra/issues/3), [#29](https://github.com/saeed-mosavat/next-infra/issues/29), [#11](https://github.com/saeed-mosavat/next-infra/issues/11) |
| N02 | 6,9 | P0 | Vary users, Host, forwarding headers, Accept, image width/quality, ETag and release bytes. Zero leakage or incorrect variants. Reject unauthorized admin and remote image requests. | [#3](https://github.com/saeed-mosavat/next-infra/issues/3), [#29](https://github.com/saeed-mosavat/next-infra/issues/29), [#11](https://github.com/saeed-mosavat/next-infra/issues/11) |
| N03 | 4,9,11 | P1 | Perform lab faults and restore above. Check quorum, external availability, recovery and loss budgets. | [#13](https://github.com/saeed-mosavat/next-infra/issues/13), [#23](https://github.com/saeed-mosavat/next-infra/issues/23), [#34](https://github.com/saeed-mosavat/next-infra/issues/34), [#37](https://github.com/saeed-mosavat/next-infra/issues/37), [#38](https://github.com/saeed-mosavat/next-infra/issues/38) |
| O01 | 11 | P1 | Repeat cold and warm runs with identical hardware, workload, concurrency and dataset for native, shared and coordinated modes. Publish percentiles, throughput, errors, invalidation lag, render counts, memory, CPU and blob costs. Verify dashboard and redaction. | [#13](https://github.com/saeed-mosavat/next-infra/issues/13), [#36](https://github.com/saeed-mosavat/next-infra/issues/36) |

For §§2, 5, 10 and 13 qualify clean install, existing app adoption, upgrade, teardown, offline mirror and runbooks alongside these gates. Check licenses, provenance, image scans, secrets and least privilege before promotion. Report actual versions, topology, test duration, retries and raw redacted results. Run full reference coverage, then change one provider at a time for NGINX, Redis, S3 and existing MinIO. Mark untested combinations Planned.
