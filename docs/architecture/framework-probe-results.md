# Framework probe results

14 December 2026 · [Issue #2](https://github.com/saeed-mosavat/next-infra/issues/2) · [Reproduction and JSON evidence](../../examples/framework-probes/README.md)

Keep native caching as the single-replica control. The three shared singular integrations replayed Pages, App, route handler and fetch entries across replicas. All three failed the successful delayed-writer trial and returned the old price after a failed invalidation and reconnection. No singular adapter qualifies for the strong cache contract. The official plural handler can replay streams but lost freshness after tag history was removed. It needs a separate design and qualification. [Evaluation criteria](validation.md#cache-handler-comparison)

## Tested pins and upstream status

| Component | Pin | License |
|---|---|---|
| Next.js and official Redis example | 16.5.1, commit `22ab07987c4de8e903097dd651c3a8ee99816a2a` | MIT |
| Node.js | 26.15.0 Lithium LTS | MIT with bundled third-party notices |
| React and React DOM | 19.3.1 each | MIT |
| ForteDigital | `@fortedigital/nextjs-cache-handler` 3.4.0 with `redis-strings` | MIT |
| Redis protocol clients | `redis` 6.4.0 for official, experimental and observation, `@redis/client` 5.12.5 for ForteDigital | MIT each |
| Valkey | 9.2.2, standalone primary from the upstream source tag | BSD-3-Clause |
| Image optimizer dependency | `sharp` 0.35.6 | Apache-2.0 |
| pnpm | 12.4.2 | MIT |
| TypeScript and typings | `typescript` 6.0.3, `@types/node` 26.6.12, `@types/react` 19.3.3, `@types/react-dom` 19.3.0 | Apache-2.0 for TypeScript, MIT for typings |

The [lockfile](../../pnpm-lock.yaml) records transitive pins and integrity hashes. The local backend was built with Apple clang 21.0.0 on macOS 27.2.1 arm64 with `MALLOC=libc`. Docker CLI 29.8.1 and Compose 5.5.1 were present and the daemon was unavailable. The comparison used direct loopback requests to production standalone builds with independent disks and one fresh Valkey process per shared run. More than one replica was started only at the points needed by the probe. The releases suite built two distinct deployment and build IDs from the same source. The image suite was rebuilt with `images.customCacheHandler` enabled. All custom singular candidates set `cacheMaxMemorySize: 0`. ForteDigital used the default Redis strings behavior and explicitly tested both initial seed policies. The official handlers are unmodified copies with their original [license](../../examples/framework-probes/handlers/upstream/LICENSE).

ADR 0035 checks identified 16.x as Active LTS, 16.5.1 as the latest stable and 26.15.0 as the current Node 26 LTS security patch. The Vercel advisory feed listed November fixes in 16.4.5 for Cache Components disclosure, image validation and `unstable_cache` disclosure. The October Cache Components advisory listed 16.4.1 as the patched version. The pinned release is beyond those patched versions. `pnpm audit --json` returned zero registry advisories for the lockfile. Recheck upstream support and advisories at qualification. [Next.js support policy](https://nextjs.org/support-policy), [Next.js release](https://github.com/vercel/next.js/releases/tag/v16.5.1), [Vercel advisories](https://github.com/vercel/next.js/security/advisories), [Node.js release](https://nodejs.org/en/blog/release/v26.15.0), [Valkey releases](https://valkey.io/download/releases/), [ForteDigital package and compatibility notes](https://www.npmjs.com/package/@fortedigital/nextjs-cache-handler)

## Singular handler evidence

Pass and fail apply only to the fixture and named assertion. Unrun means the wider gate still needs evidence. “Local pass” is the independent native control.

| Cache family and assertion | Native | Official Redis | ForteDigital | Experimental |
|---|---|---|---|---|
| C01 Pages runtime HTML and client JSON agree, same-replica reuse, reverse A/B | Local pass, B generated independently | Pass | Pass | Pass |
| C04 App page and cached route handler replay, reverse A/B | Local pass, independent B generation | Pass | Pass | Pass |
| C04 Fetch shares one origin call despite a fresh outer render, reverse A/B | Local pass, independent B origin call | Pass | Pass | Pass |
| C04 No-store stays uncached | Pass | Pass | Pass | Pass |
| C05 App path invalidation on B reaches A | Unsupported across native replicas | Fail, A held revision 100 through the probe deadline | Pass, A read 80 | Fail, A held revision 100 through the probe deadline |
| C05 Tag immediate expiry and same-action read after `updateTag` | Local pass, A retained its old value after the action on B | Pass | Pass | Pass |
| C05 Tag `max` freshness behavior | Unsupported across native replicas | Replaced the value immediately | Replaced the value immediately | Replaced the value immediately |
| C09 Join C after regenerating a seeded Pages path | C served its own build seed | Pass for observed runtime handoff | Default seed registration failed, preserve-existing passed | Pass for observed runtime handoff |
| C10 Successful late writer and fresh read on C | Local control, C generated 80 | Fail | Fail | Fail |
| C10 Render error and fresh read on C | Local control, C generated 80 | Pass | Pass | Pass |
| C10 Remove inline tag index before immediate expiry | Unsupported for a shared index | Fail | Pass for one missing hash field | Fail |
| C12 Failed invalidation then reconnect with old bytes intact | Unsupported for a shared-backend outage | Fail | Fail | Fail |
| Image local mode while Pages remain shared | Pass for local image control | Pass | Pass | Pass |
| Image opt-in, same WebP bytes on B after one source call | Unsupported for cross-replica image cache | Pass | Fail, HTTP 500 on cached read | Pass |

A fresh native A request generated the runtime Pages path once. A second request to A reused its marker, while B generated a different marker that matched its own client JSON. The shared trials matched A's marker on B. The fetch route forces a fresh outer render by awaiting a connection and reports its upstream invocation number separately. That allowed the same upstream result to be distinguished from full-route reuse. Most C01 and C04 calls were individual warm and cold requests. Latency and backend memory in the JSON are observations from this small workload. The controlled capacity and latency comparison remains unrun.

The singular wrapper recorded constructor options and calls to `get`, `set`, `revalidateTag` and `resetRequestCache`. Page lookups were route-scoped and carried `kind` and `isFallback`. App lookups also carried `isRoutePPREnabled`. Fetch lookups carried explicit and soft tag context. Page and route writes carried cache-control context. App page and route values carried headers, and App page values included RSC data. `revalidateTag` supplied an array of tags and, for profiled operations, an expiry argument. Injecting a `get` error surfaced as HTTP 500. A `set` error during a cacheable fetch allowed HTTP 200 without a stored value. A `revalidateTag` error allowed the Route Handler to report HTTP 200 and dispatched even when the handler trace showed a throw. Treat HTTP completion and backend commit as separate events.

ForteDigital's default registration replayed the revision-100 build seed into the shared backend after B had written revision 80. The preserve-existing registration kept revision 80 in the same schedule. Native C served its independent disk seed. Official and experimental integrations did not register C's build files and read B's regenerated entry. The isolated empty-backend requests also recorded the first seed lookup and origin count.

Image opt-in used a counted local image source. In local mode each replica fetched the source once and no singular IMAGE call was observed. In opt-in mode Next.js called singular `get` with `kind: IMAGE`, then `set` with cache-control context and the image buffer, ETag, extension, upstream ETag and revalidation metadata. Official and experimental replayed identical WebP bytes on B. ForteDigital returned a cache hit with HTTP 500 on replay. The observed response to the conditional request was HTTP 200 for the working combinations. This is a one-width, one-quality, one-format probe.

## C10 and C12 counterexamples

**Late publication.** A read 100 and paused at the origin barrier. B edited to 80, invalidated and published 80. A resumed and returned 100. A new C lookup returned 100 for all three singular candidates. When A resumed with an error, C read 80. The singular trace exposes the key and tags when the individual cache operations run. The tested integrations did not acquire or enforce a generation token covering the work between lookup and publication. The experimental adapter atomically updates the entry and index and still allows this race.

**Index interleaving.** The relay held the official singular `SADD` for the price tag after Valkey stored the entry. A backend observation confirmed a new cache key existed and the price index did not. B invalidated that tag during the gap. After indexing resumed, a fresh B lookup returned 100. This interleaving requires no failures in the origin, Valkey or Next.js processes.

**Missed notifications.** With B disconnected, A immediately expired one tag and applied `max` to a second independent tag on the same entry. B reconnected and read 80 in the shared singular trials. The unrelated entry kept its original upstream invocation. This demonstrates that schedule on reachable primary state. Profile compliance under other interleavings remains unrun.

**Index loss.** The observer removed the price tag set from official and experimental, then attempted expiry while leaving the cached value and its catalog tag intact. Both continued serving 100. In ForteDigital the observer removed the new entry's field from the shared tags hash. The reader discarded the old value and both replicas read 80. The plural trial removed the tag timestamp after a confirmed mutation while retaining the stored stream. Both configured official handlers served revision 100.

**Outage and recovery.** Both Redis connections were cut while preserving all cached bytes, then the origin changed from 100 to 80. Immediate invalidation over B's Route Handler returned HTTP 200 for all shared candidates. Official and experimental surfaced a handler throw. ForteDigital returned from the handler while its backend connection was cut. Each candidate made four origin reads for four concurrent requests in the full outage trial. After reconnection the first eligible read on A returned 100. On the partial cut, healthy A served 100 and disconnected B fetched 80. A later healthy invalidation made 80 eligible. This was an isolated single-primary run with no automatic app restarts.

**Delay.** The relay held an in-flight `GET` without closing the connection. Official and ForteDigital reached the runner's 2,200 ms deadline. Experimental's configured 600 ms command timeout produced an uncached 80 response in roughly 0.6 seconds. That bounds this experimental client wait in the tested setup. It allowed an origin render.

## Plural handlers

| C06 assertion | Native control | Official Redis | ForteDigital | Experimental |
|---|---|---|---|---|
| Default and remote stream replay across replicas | Unsupported, each replica produced its own stream | Pass for both configured handlers | Unsupported in this integration | Unsupported in this integration |
| Immediate tag and soft-path behavior | Local control | Read revision 80 after immediate expiry, soft-path lookup exercised | Unsupported | Unsupported |
| Lost tag history with old stream still stored | Unsupported for shared state | Fail, both default and remote served 100 after the corresponding history record was removed | Unsupported | Unsupported |
| Render rejection followed by a fresh read | Stream lacked a success marker on A, B rendered normally | Stream lacked a success marker on A, B rendered normally | Unsupported | Unsupported |
| Offline `updateTags` error to caller | Unsupported for shared state | Fail, handler threw and HTTP still reported dispatched | Unsupported | Unsupported |
| Cache Components plus Pages Router | Hybrid build and Pages runtime request passed | Hybrid build and Pages runtime request passed | Unrun | Unrun |

Observed plural calls included `get(cacheKey, softTags)`, `set(cacheKey, pendingEntry)`, `refreshTags`, `getExpiration` and `updateTags(tags, durations)`. A resolved pending entry contained a readable stream, tags, timestamp, and stale, revalidate and expire durations. A rendered error appeared after HTTP 200 and the official handler's stream drain threw. [Plural API](https://nextjs.org/docs/app/api-reference/config/next-config-js/cacheHandlers)

### Cache Components qualification (C06)

[Issue #5](https://github.com/saeed-mosavat/next-infra/issues/5) ran the dedicated plural build with the same Next.js, Node.js and Valkey pins listed above. The [reproduction commands](../../examples/framework-probes/README.md#cache-components-c06) produce per-replica observations and a machine-readable verdict. Both supported probe configurations built successfully with the App and Pages Router enabled. ForteDigital and the experimental singular integration have no plural handlers in this fixture.

| Check | Official Redis observation |
|---|---|
| Default and remote replay | Each direction took one origin call per cold key. Reader A and reader B returned the writer's marker, and their cached stream digests matched for each directive. |
| Explicit and soft tags | Immediate tag expiry and a separate `revalidatePath('/stream-probe')` trial both changed the observed revision from 100 to 80 for both directives. |
| `cacheLife` | With revalidate at 1 second and expiry at 3 seconds, B served revision 100 while the origin refresh was paused, then A read 80. The first read after a separate entry expired returned 80. |
| Rejected pending entry | The injected pending promise rejected and the handler's `set` threw. The first response was HTTP 200, the next replica regenerated and a third reader reused the new value. The origin counted two renders. |
| Dynamic hole and private exclusion | The public marker matched across requests while the dynamic hole reflected each request header. Four private requests across two replicas returned the expected synthetic viewer or anonymous marker. Valkey recorded zero additional GET, MGET or SET calls through a 250 ms window after the final response, and the handler logs showed zero shared lookups or writes. |
| Hybrid router build | Pages runtime HTML matched the same replica's client JSON. The App Router exercised both Cache Components directives in the same standalone build. |
| Healthy invalidation commit | Both directives returned HTTP 200, the handler returned successfully and independent Valkey reads observed the expected explicit and path tag timestamps advance. |
| Tag history and offline acknowledgement | Removing the recorded tag timestamp left revision 100 eligible for both directives. With Valkey disconnected, the handler threw and HTTP still returned 200 with `dispatched: true`. |

Native reproduced independent stream generation and passed the local dynamic, private and hybrid checks. In the native short-lifetime trial the held stale lookup exceeded the 2.2-second request deadline for each directive, then the next read returned 80. Expired entries regenerated normally. The privacy probe covers direct server requests for synthetic cookies. Client prefetch, browser cache behavior and other providers remain outside this run.

Production support remains blocked. The reference handler's replay and hybrid build results support further experiments, while lost tag history and the successful-looking response to a failed invalidation prevent qualification. `--require-c06` reports the reference result with exit status 1.

## Two-build requests

Both standalone builds returned their own Pages build ID in client JSON and responded 404 to the other build's Pages data URL. Each served its own referenced JavaScript chunk and accepted its own progressive-enhancement Server Action form. Sending `RSC: 1` with a deployment ID and no RSC query marker yielded a 307 to the RSC URL, then 200 with a Flight payload. Native and experimental returned their respective release markers. Official and ForteDigital reused release A's cached Flight data and Pages runtime marker from B in the shared backend. Experimental isolated the release values and a retained-release edit made the new price available in both releases. Native A's edit reached only A. These are direct request traces. Proxy routing, browser prefetch and hydrated action affinity remain open. [Singular API](https://nextjs.org/docs/app/api-reference/config/next-config-js/incrementalCacheHandlerPath)

## Remaining qualification

Combined late-writer and old-seed restart, interruption during an in-flight publication, timing across fallback modes, broader image variants and restart checks, privacy, eviction pressure, object references, full browser traces, cluster networking, Sentinel promotion, snapshot restore and deployment-scale limits are unrun. The inline probes do not qualify P0 or P1. Use native for the local control, the official singular code as an example of payload decoding and image replay, and ForteDigital's preserve-existing registration as a seed-handling reference. Release isolation, publication fencing, invalidation receipt and recovery require further work before any reuse decision. Evaluate Cache Components separately once missing metadata can be distinguished from a valid uninvalidated state. [Full release gates](validation.md#requirement-matrix)
