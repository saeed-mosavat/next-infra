# Two-release cache and rollback proof

14 December 2026 · [Issue #18](https://github.com/saeed-mosavat/next-infra/issues/18) · [D03 validation](validation.md#release-cache-lifecycle)

```sh
LOCAL_PROOF_OUT=/tmp/next-infra-d03 examples/local-proof/check-release-lifecycle.sh
```

The run used Docker Engine 29.8.1 and the [pinned fixture](local-proof-results.md#pins-and-topology). It built two distinct standalone images with two replicas of each. A fifth replica shared the first image and warm origin data but used an unrelated environment namespace. The cache and HAProxy control interfaces stayed on an internal Compose network.

| Check | Observation |
| --- | --- |
| Release and replica isolation | Initial generation used one dynamic fetch origin call per namespace, in order A, B and unrelated. Each peer reused its own release's origin response while regenerating the outer dynamic HTML. App ISR peers reused the first rendered marker. A returned a bare count and B returned an `output` element for the same URL. |
| Shared invalidation | Retained A committed immediate expiry through HAProxy while B was active. Both pools returned revision 80 and independently regenerated. After rollback, retained B committed immediate expiry while A was active. Both pools returned revision 60 with their respective HTML shapes. The unrelated environment kept its warm revision 100 reads throughout. Two independently observed Valkey receipts survived cleanup. |
| Native optimized image | Both releases served WebP at the same optimizer URL with one source call each, including reuse on a second replica. The hashes were `def5fb6fc02946d82b1cae46ba09898e4895450bc45d11f8ee79db1901433624` for A and `86e70913bbcfb85b9c83d829ef0f49e6634bae4bd697c48deacc04eab5c0317d` for B. Rollback before cleanup returned A's cached bytes without another source call. |
| Retirement race | Before the 3,000 ms grace elapsed the retiree's requests returned HTTP 410 and its cache remained present. Reactivating A before its queued job ran preserved its page and fetch entries. That job reported `superseded`. |
| Automatic cleanup and cold restore | The second job ran 3,146 ms after retirement while the command container was absent. It removed four A entries and zero on retry. B's four entries, the unrelated warm reads, shared tag history, A's static asset bytes and both image IDs survived. The next rollback regenerated A's page, fetch and optimized image using revision 60 and the original A image source. Both replica pools had zero container restarts. |

The runtime handler's experimental key format now includes an explicit release owner digest. An existing experimental cache starts cold under this format. Its old values remain subject to the original expiry. The worker deletes only entries with the retired release's owner and the specific experimental environment prefix. This run covers inline Valkey values and references to their shared tag history. External payloads and object cleanup are covered by the separate hybrid-storage trial.

The lab models two live release pools, explicit activation and retirement, a shortened real-time grace interval and a single maintenance process. Routing state and cleanup history live in that process for the duration of the Compose run. Durable state, interruption of maintenance, multi-worker fencing, release artifact storage and cluster integration require their respective qualification runs. Full browser signal precedence and routing expiry are covered by the [separate routing lab](local-routing-results.md).
