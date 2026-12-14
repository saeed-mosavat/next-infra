# Local cache proof results

14 December 2026 · [Issue #3](https://github.com/saeed-mosavat/next-infra/issues/3) · [Reproduction commands](../../examples/local-proof/README.md)

The isolated Compose run reproduced public Pages ISR, App ISR, cached Route Handler and Data Cache reuse between standalone replicas. In each family, a successful delayed writer still published revision 100 after B's confirmed invalidation and revision 80 publication. The configuration-only experiment leaves the stronger write-fencing guarantee unsupported. [ADR 0001](../adr/0001-invalidation.md), [recorded observations](local-proof-observations.json)

## Pins and topology

| Component | Pin |
|---|---|
| Next.js | 16.5.1 |
| Node.js | 26.15.0 on Debian Bookworm slim |
| React, React DOM | 19.3.1 |
| pnpm | 12.4.2 |
| Valkey | 9.2.2 standalone on Alpine |
| HAProxy | 3.2.14 on Alpine |
| Redis client, sharp | 6.4.0, 0.35.6 |

[The Compose definition](../../examples/local-proof/compose.yaml) and [reference Dockerfile](../../examples/local-proof/Dockerfile) pin the base image manifests. The [workspace lockfile](../../pnpm-lock.yaml) records transitive pins and integrity hashes. The main qualification ran Linux arm64 containers under Docker Desktop engine 29.8.1. A, B and joining C used the same `release-a` standalone image with independent writable layers. Valkey used inline values and protected metadata with a 128 MiB `noeviction` ceiling. The Compose bridge had external access disabled and the fixtures did not restart during the run.

## Qualification observations

| Validation | Observation | Result |
|---|---|---|
| C01/C04 public cache reuse | Fresh A→B and B→A keys produced one origin call per direction for Pages HTML and client JSON, App HTML and Flight, cached Route Handler and fetch. The fetch route rendered a fresh outer response each time. The native control repeated each family on one replica and the no-store fetch fetched twice. | Pass for observed paths |
| C02 timed and on-demand Pages ISR | Timed Page fallback shell appeared, then populated HTML and client JSON agreed on revision 100 and later revision 80. The origin served one cold render and one refresh. `res.revalidate` returned 200, and Valkey independently held the replacement. The rewritten HTML path and canonical client JSON agreed on revision 80. | Pass for the fixture's blocking and `fallback: true` paths |
| C03/C08 private exclusion | Thirty responses covered anonymous and two synthetic signed-in identities across Pages SSR, App HTML and Flight, API and Pages preview with replica swaps. No private marker appeared in another session or in populated Valkey entries. | Pass for the fixture |
| C05 scoped invalidation | Fetch and tagged App and Route output gave 80 on the first eligible read after immediate expiry. App and Route path invalidation also yielded 80. Fetch `max` first served 100 and converged to 80 within the declared 2 s. The tagged App and Route `max` trials used a blocking miss and returned 80. A separate fetch retained its warm upstream response. The `updateTag` action logged an in-action read of 80, and the next eligible peer read was 80. | Pass for the measured expiry and path operations and Fetch `max`. Route output stale-while-revalidate is unsupported |
| C07 hybrid routing variants | The standalone hybrid build reused App and localized Pages entries under `/proof`. Pages `en` and `sv` each matched their HTML, client JSON and rewritten path, with separate cache entries and one source call per locale. Localized redirects returned 307, and the missing and error controls returned 404 and 500. Chromium prefetched Pages JSON and App Flight on B, rendered A's warm entries and returned to the links via browser history without an extra origin read. | Pass for the fixture |
| C09 seed and interrupted publication | Clean Valkey required one origin read of the seeded path at revision 100. After on-demand regeneration published 80, old-build C read 80 with zero additional origin calls. Cutting an in-flight publish before the relay forwarded it left neither the entry nor its tag record visible. | Pass for observed schedules |
| C10 delayed writer and damaged metadata | For Pages, App, tagged Route Handler and fetch, A's successful writer finished after B published 80, then C read 100. C read 80 for all four families when the delayed writer failed. Removing a tag history while preserving old bytes made the next read fetch 80. Truncated, malformed, oversized and unknown-schema payloads produced bounded misses. | Write fencing unsupported. Missing history and corrupted values passed |
| C12 unavailable, delayed or uncertain primary | A healthy invalidation made 80 eligible after the disconnected reader restored. With A and B cut, the invalidation endpoint returned HTTP 200 without a receipt while four proxied public requests completed with four source calls. After both reconnected, A and B read 80 and reused the same upstream result. When only the invalidating replica was cut, its healthy peer served 100 until a later verified commit. When a committed invalidation's reply was lost, HTTP returned 200, the handler logged `unknown`, the independent receipt existed and the next eligible read was 80. | Pass for measured recovery and diagnostics. Strict freshness during a mutation-only cut remains unsupported |
| C12 proxied origin budget | With Valkey unavailable to A and B, HAProxy admitted four active source calls per replica. The fifth request on each replica waited about 0.5 s, received 503 and made zero source calls. | Pass for the measured A/B request path |
| N01/N02/W10 transport | The shell reached the client before the counted origin barrier released on the direct and HAProxy paths. The fixture kept relative redirect, media type, cookie and no-store behavior. HAProxy replaced forged forwarding values. App Flight returned the observed 307 query redirect then 200 `text/x-component`. The direct and proxied image matched byte for byte with the same MIME type and ETag, using one source call. | Pass for local HTTP/1.1 fixture |

The local caps are a 600 ms command timeout, no per-command retries, 300 ms initial-connect wait, 16 queued client commands, four proxied connections per replica and a 500 ms HAProxy queue timeout. The outage trial generated four source calls for four proxied requests. The recorded delayed lookup completed in 607 ms against a declared 1.8 s ceiling. Request-local Next.js memoization remains in the framework. Deployment-wide load and reconnect retry under prolonged pressure remain unqualified.

The reconnect experiment advances a shared epoch when a replica reconnects and rules out entries published before that epoch, including unrelated entries. A tag history carries a generation floor and up to 32 changes. A lost history or history older than the retained floor makes the dependent entry ineligible. A `max` response for cached route output uses a blocking miss because the handler has no independent stale flag for route entries. The Fetch Data Cache trial used `lastModified` to communicate a stale response while keeping the authoritative expiry journal. Broader profile semantics, absent `fallback: false` paths, delayed image writers and interruption after partial primary failure are unrun. The publication record includes a release/key context and cache metadata. Its public `get` and `set` hooks did not expose a stable token linking a given origin read with its later publication.

## Image matrix

| Handler and mode | Observed result |
|---|---|
| Native optimizer | Local control passed source, width, quality, Accept and expiry trials. |
| Experimental local proof, native image cache | All five variants and expiry passed alongside shared Pages and fetch reuse. The local Compose run observed zero shared IMAGE handler calls and zero IMAGE entries. |
| Experimental local proof, shared image opt-in | The standalone three-mode host matrix passed baseline plus individually varied source, width, quality and Accept. A made one source call for each cold optimizer key. B and a fresh B instance reused the independently observed IMAGE entry. The MIME type, dimensions, bytes, ETag and conditional status matched native, and expiry caused one source refresh. |
| Official Redis comparison | Its one-variant WebP replay passed and used one source call. Wider matrix and restart were unrun for this adapter. |
| ForteDigital comparison | First WebP response returned 200, then conditional and B cached reads returned HTTP 500. Shared mode remains unsupported at this pin. |

The optimizer returned HTTP 200 for the conditional requests in working combinations in this fixture. Cross-release artifacts, cluster storage recovery and release qualification are tracked in the [validation plan](validation.md). The recorded run took 7 s to build the fixture with cached layers and 10 s for Compose startup and readiness. These timings exclude the compatibility workload and apply to the local lab with its dependencies already available.
