# Delivery order

[GitHub map #1](https://github.com/saeed-mosavat/next-infra/issues/1) tracks the work. The tables below reflect the native blocking links verified on 13 December 2026. Follow live GitHub dependencies when they change. Issue numbers are identifiers, not a required execution order.

Start implementation with [#2](https://github.com/saeed-mosavat/next-infra/issues/2). Documentation planning can proceed independently. Every implementation issue should include reproducible commands, observed evidence, limitations and matching operator guidance. Use the [validation matrix](validation.md#requirement-matrix) for required outcomes. All checks remain unrun.

## Planning checkpoints

- After framework probes, #17 reviews the observed contracts before #3 and #4 start.
- After both local proofs, #22 checks the P0 breakdown against their results before cluster integration.
- After P0, #25 checks production tasks and measured gaps before HA qualification. Revisit the deployment-wide origin budget in #9.

At each checkpoint, reuse the existing tickets, split only where necessary and verify that new dependencies preserve an acyclic graph. A review must never wait for the work it gates.

## P0 · Functional release (0.x)

| Issue | Deliverable | Direct blockers | Key [ADRs](../adr/) |
|---|---|---|---|
| [#2](https://github.com/saeed-mosavat/next-infra/issues/2) | Framework probes | None | 0001, 0009, 0035 |
| [#17](https://github.com/saeed-mosavat/next-infra/issues/17) | Revisit the local proof and routing plan after framework probes | #2 | 0001, 0002, 0005 |
| [#3](https://github.com/saeed-mosavat/next-infra/issues/3) | Local proof | #2, #17 | 0005, 0006, 0013, 0015, 0019, 0022 |
| [#4](https://github.com/saeed-mosavat/next-infra/issues/4) | Local release routing | #2, #17 | 0002 |
| [#6](https://github.com/saeed-mosavat/next-infra/issues/6) | Deployment workflow | #3 | 0003, 0020, 0025, 0026, 0032 |
| [#7](https://github.com/saeed-mosavat/next-infra/issues/7) | Disposable lab automation | #4 | 0007 |
| [#15](https://github.com/saeed-mosavat/next-infra/issues/15) | Hybrid cache storage | #3 | 0010, 0011, 0015 |
| [#16](https://github.com/saeed-mosavat/next-infra/issues/16) | Landing page and searchable documentation site | None | 0026 |
| [#18](https://github.com/saeed-mosavat/next-infra/issues/18) | Verify cross-release cache lifecycle and image rollback | #3, #4 | 0002, 0012, 0015 |
| [#19](https://github.com/saeed-mosavat/next-infra/issues/19) | Qualify hybrid storage on three independent hosts | #7, #15 | 0007, 0011, 0036 |
| [#20](https://github.com/saeed-mosavat/next-infra/issues/20) | Build the landing page and searchable documentation site | #16 | 0026 |
| [#21](https://github.com/saeed-mosavat/next-infra/issues/21) | Verify independent installation and release provenance | #3 | 0008, 0009, 0028, 0034, 0035 |
| [#22](https://github.com/saeed-mosavat/next-infra/issues/22) | Revisit and split the functional release before integration | #3, #4 | 0017, 0028 |
| [#26](https://github.com/saeed-mosavat/next-infra/issues/26) | Inventory dependencies and validate version overrides | #6, #21 | 0033, 0035 |
| [#27](https://github.com/saeed-mosavat/next-infra/issues/27) | Install an existing cluster profile with scoped permissions | #6, #22 | 0004, 0024, 0030, 0031 |
| [#28](https://github.com/saeed-mosavat/next-infra/issues/28) | Apply reviewed plans from a fresh CI runner | #27 | 0003, 0027, 0032, 0034 |
| [#29](https://github.com/saeed-mosavat/next-infra/issues/29) | Activate and reconcile Kubernetes release routing | #18, #27 | 0002, 0017, 0021, 0027 |
| [#30](https://github.com/saeed-mosavat/next-infra/issues/30) | Share, detach and clean up infrastructure safely | #15, #27 | 0003, 0004, 0020, 0023 |
| [#31](https://github.com/saeed-mosavat/next-infra/issues/31) | Restore and revoke releases from durable history | #15, #29 | 0018, 0020, 0025, 0029 |
| [#35](https://github.com/saeed-mosavat/next-infra/issues/35) | Migrate versioned configuration explicitly | #6 | 0026 |
| [#40](https://github.com/saeed-mosavat/next-infra/issues/40) | Plan and enforce rollout capacity across releases | #18, #27 | 0016, 0017 |
| [#8](https://github.com/saeed-mosavat/next-infra/issues/8) | Functional release | #4, #6, #7, #15, #16, #18, #19, #20, #21, #22, #26, #28, #30, #31, #35, #40 | 0019, 0028 |

## P1 · Production release (1.0.0)

Attempt #5 immediately after #3. A passing C06 is required for P1. Production consistency experiments can overlap P0. Official skills ship in P1 and remain optional for operators.

| Issue | Deliverable | Direct blockers | Key [ADRs](../adr/) |
|---|---|---|---|
| [#5](https://github.com/saeed-mosavat/next-infra/issues/5) | Cache Components | #3 | 0001, 0005 |
| [#9](https://github.com/saeed-mosavat/next-infra/issues/9) | Production consistency | #5, #7, #15, #18 | 0001, 0006, 0013, 0014 |
| [#10](https://github.com/saeed-mosavat/next-infra/issues/10) | Production rollout hardening | #8, #9 | 0012, 0017, 0019 |
| [#11](https://github.com/saeed-mosavat/next-infra/issues/11) | Provider qualification | #5, #9 | 0010, 0011, 0015, 0036 |
| [#12](https://github.com/saeed-mosavat/next-infra/issues/12) | Fresh Linux servers | #8 | 0004, 0020, 0031 |
| [#23](https://github.com/saeed-mosavat/next-infra/issues/23) | Verify Kubernetes isolation, upgrades and teardown | #8 | 0004, 0024, 0030 |
| [#24](https://github.com/saeed-mosavat/next-infra/issues/24) | Qualify an existing RWX volume for immutable assets | #8 | 0025 |
| [#25](https://github.com/saeed-mosavat/next-infra/issues/25) | Revisit and split HA qualification after the functional release | #8 | 0005, 0006, 0028 |
| [#32](https://github.com/saeed-mosavat/next-infra/issues/32) | Mirror and verify a disconnected installation | #8, #26 | 0033 |
| [#33](https://github.com/saeed-mosavat/next-infra/issues/33) | Verify signed toolkit artifacts and strict plan approvals | #8, #28 | 0034 |
| [#34](https://github.com/saeed-mosavat/next-infra/issues/34) | Back up and restore toolkit state after cluster loss | #8, #25 | 0018, 0029 |
| [#36](https://github.com/saeed-mosavat/next-infra/issues/36) | Qualify optional monitoring and incident alerts | #8, #25 | 0022 |
| [#37](https://github.com/saeed-mosavat/next-infra/issues/37) | Recover redundant ingress and renew certificates | #12, #25 | 0017, 0021 |
| [#38](https://github.com/saeed-mosavat/next-infra/issues/38) | Reproduce a release on fully self-hosted CI | #12, #25, #32 | 0019, 0028, 0031, 0033 |
| [#39](https://github.com/saeed-mosavat/next-infra/issues/39) | Deliver optional operator skills from tested CLI workflows | #8, #35 | 0026, 0030 |
| [#13](https://github.com/saeed-mosavat/next-infra/issues/13) | HA qualification | #10, #11, #12, #23, #24, #25, #33, #34, #36, #37, #38, #39 | 0007, 0014, 0028 |

## P2 · Expansion

Include preview automation, advanced DNS and proxy automation, custom placement and scaling, alternative secret integrations, build automation, imgproxy, GitOps, alternative schedulers and runtime filesystem adapters as demand warrants. Shared RWX assets belong to P1.

| Issue | Deliverable | Direct blockers | Key [ADRs](../adr/) |
|---|---|---|---|
| [#14](https://github.com/saeed-mosavat/next-infra/issues/14) | Expansion | #13 | 0003, 0036 |

## Later task — Evaluate optional application utilities (Option C)

Deferred until after the first functional release. Depends on #8 and measured gaps from C10, C11 or C12. No P0 task depends on this work.

1. Reproduce a case where configuration alone cannot prevent obsolete writes, confirm invalidation or bound duplicate work.
2. Compare native behavior with a small opt-in utility for that operation. Test the surrounding page cache separately and measure changes to application code.
3. Document guarantees, failure cases and adoption cost. Decide whether to ship the utility or retain configuration-only integration. Keep the existing path usable without it.

## Qualification work

* P0 integration and outage policy are settled. Verify native invalidation evidence and bounded regeneration through C12. During [P1 production consistency](https://github.com/saeed-mosavat/next-infra/issues/9), revisit deployment-wide origin budgets using measured C11 and C12 results. Record the decision at the [HA planning review](https://github.com/saeed-mosavat/next-infra/issues/25) or link the pending experiment if it is still running.
* Standalone and Sentinel are settled. Test the [recovery defaults](delivery.md#operating-defaults) against declared recovery budgets.
* P0 version-aware routing is settled. Verify signal precedence, HAProxy map updates and recovery behavior. Measure capacity at the accepted defaults.
* Initial runtime scope is settled. Refresh exact patch pins at implementation and follow the CI cadence in the implementation baseline.
* Original code uses [Apache-2.0](../adr/0008-project-license.md). Before publication, verify package metadata and bundled license files, inventory redistributed dependencies and include required third-party notices.
* Per-component ownership is settled. Test least-privilege discovery and restore. Lab sizing, provider and cost limits depend on the authorized experiment.

Only promote a provider after its stated contract passes. Record partial evidence as Experimental, pinned contract coverage as Compatible and maintained full end-to-end coverage as Reference.
