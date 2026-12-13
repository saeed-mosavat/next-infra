# Delivery order

See the [GitHub Issues map](https://github.com/saeed-mosavat/next-infra/issues?q=label%3Awayfinder%3Amap) for current status. IDs refer to the [matrix](validation.md). Each slice should include a reproducible script, observed results, limitations and updated operator instructions.

| Order | Depends on | Exit criteria |
|---|---|---|
| 01 · Framework probes | Next.js 16.x and Node.js 26 LTS (accepted) | Capture real handler calls, context fields, error propagation, cold seeds, image opt-in and two-build request traces. Publish the [four-way comparison](validation.md#cache-handler-comparison), including C10 and C12 counterexamples, before choosing an adapter. Record exact package licenses and pins. |
| 02 · Local proof | 01, ADRs 0005, 0006, 0013 and 0015 | Maintain a reference Dockerfile and test the [application contract](application-contract.md) against the fixtures. Include structured logs, private diagnostics and cache counters under ADR 0022. One demo command starts three replicas per selected fixture, HAProxy, Valkey and counted origin. One test command runs native controls and shared tests C01–05, C07–09, local C12 and N01–02. Compare [native local and shared image modes](validation.md#native-image-caching) for P0. Demonstrate timed and on-demand invalidation and prove cross-process reuse. |
| 02a · Local release routing | 01, ADRs 0002 and 0012 | Verify release-isolated fetch results, bidirectional invalidation and retirement cleanup across rollback. Run two distinct builds behind HAProxy in Compose. Pass D01–D03 for Pages, App and hybrid fixtures, including old tabs and rollback. Can proceed alongside 02. |
| 02b · Hybrid cache storage | 02, ADRs 0010 and 0011 | Test [Garage first](object-storage.md), storage role isolation and the P0 external S3 path. Evaluate SeaweedFS if Garage falls short. Pass P0 C13 on Valkey alone and with S3, including outage recovery and automatic whole-entry placement by kind and serialized size. Document measured defaults and hard limits. Verify isolation, interrupted writes, cleanup and hybrid IMAGE round trips. Attempt Redis qualification with the same provider and report gaps. |
| 03 · Cache Components | 02 | Run C06 on a dedicated fixture and publish hybrid probe results. Block production support on failing C06. |
| 03a · Deployment workflow | 02, ADRs 0003 and 0020 | Implement doctor, status and releases with explicit unavailable metrics. Generate YAML interactively and validate equivalent handwritten YAML. Run the same local plan and deployment unattended. Pass W01–02 and local [W08–09](validation.md#configuration-and-secret-handling). |
| 03b · Disposable lab automation | 02a, ADR 0007 | Accept existing inventory, configure test hosts with Ansible, evaluate OpenTofu and automate lab creation and teardown. Verify fault targets and cleanup after interrupted runs. |
| 03c · Landing page and documentation site | Plan in parallel with 02–03b | Pass [W11](validation.md#documentation-and-discoverability) against the release candidate. Keep reference material and tested examples current with each feature. |
| 04 · Functional release | 02a, 02b, 03a, 03b, 03c, ADRs 0002, 0016, 0017, 0018, 0019 and 0021 | Pass both [P0 ingress paths](validation.md#ingress-and-tls), DNS diagnostics and configurable request limits. Pass [application image acceptance](validation.md#application-image-acceptance) for P0. Verify [release history and restoration](validation.md#release-history-and-restoration) for retained and retired targets. Verify [fixed and CPU-based scaling, presets, spread and rollout capacity warnings](validation.md#scaling-and-rollout-capacity). Schema-validated Helm chart on an existing cluster, retained HTTP origin, immutable release manifests, D01–D03 on release-specific Kubernetes Services plus the rolling baseline. Verify existing application source stays unchanged in both repository layouts, JS/TS config, diagnostics, cleanup protection and portable CI scripts. Pass W03 and W05–11 including operator-triggered rollback and interruption recovery. Repeat D01–D03 across hosts in a disposable development lab. |
| 05 · Production consistency | 03, ADR 0014, recovery objectives | Pass C10–12 within explicit boundaries, including lost tag history and delayed publication. Verify primary reads and bounded recovery after lost invalidations. Document failover, reconciliation, eviction, format upgrades, overload, stale incidents and cold recovery. |
| 06 · Production rollout hardening | 04, 05 | Test optional public warming against concurrent invalidation. Pass D04–05 and repeat D01–03 during key rotation and failover. Exercise failed deployment and asset recovery runbooks. |
| 07 · Provider qualification | 03, 05 | Complete P1 C13 including existing MinIO and any deferred Redis coverage, NGINX protocol parity and image regression tests. Publish pinned coverage, credential requirements, backup responsibilities, lifecycle and migration caveats. |
| 07a · Fresh Linux servers | 04, ADRs 0004 and 0020 | Provision an isolated lab and verify repeat runs, mixed ownership and independent releases with W04. |
| 08 · HA qualification | 06, 07, 07a | Verify the [optional monitoring profile](validation.md#observability-and-privacy) under ADR 0022. Automate N03 and O01 on three independent servers with an external load generator. Test cert-manager renewal, redundant entry points and HAProxy failover. Rehearse Sentinel promotion, persistent restore, node loss, capacity and incident diagnostics. Automate self-hosted registry provisioning and reproduce a release with a dedicated remote builder and mirrored dependencies. |
| 09 · Expansion | 08, demonstrated demand | Evaluate automated DNS changes, external HAProxy provisioning, advanced proxy caching, direct OpenBao, Vault and SOPS integrations, Dockerfile generation, comprehensive automated image validation, automatic rollback, custom autoscaling metrics, automatic machine provisioning, optional imgproxy integration, immutable image reuse across releases, placement customization, GitOps, other schedulers, filesystems and adapters individually against existing gates. |

## Later task — Evaluate optional application utilities (Option C)

Deferred until after the first functional release. Depends on 04 and measured gaps from C10, C11 or C12. No P0 task depends on this work.

1. Reproduce a case where configuration alone cannot prevent obsolete writes, confirm invalidation or bound duplicate work.
2. Compare native behavior with a small opt-in utility for that operation. Test the surrounding page cache separately and measure changes to application code.
3. Document guarantees, failure cases and adoption cost. Decide whether to ship the utility or retain configuration-only integration. Keep the existing path usable without it.

## Qualification work

* P0 integration and outage policy are settled. Verify native invalidation evidence and choose recovery mechanics and load limits through C12.
* Standalone and Sentinel are settled. Test the [recovery defaults](delivery.md#operating-defaults) against declared recovery budgets.
* P0 version-aware routing is settled. Verify signal precedence, HAProxy map updates and recovery behavior. Measure capacity at the accepted defaults.
* Initial runtime scope is settled. Refresh exact patch pins at implementation and follow the CI cadence in the implementation baseline.
* Original code uses [Apache-2.0](../adr/0008-project-license.md). Before publication, verify package metadata and bundled license files, inventory redistributed dependencies and include required third-party notices.
* Per-component ownership is settled. Test least-privilege discovery and restore. Lab sizing, provider and cost limits depend on the authorized experiment.

Only promote a provider after its stated contract passes. Record partial evidence as Experimental, pinned contract coverage as Compatible and maintained full end-to-end coverage as Reference.
