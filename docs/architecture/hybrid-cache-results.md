# C13 local hybrid cache results

17 December 2026 · [Hybrid cache storage](https://github.com/saeed-mosavat/next-infra/issues/15) · [C13 validation](validation.md#hybrid-storage-and-isolation)

Run on Node.js 26.15.0, pnpm 12.4.2 and Docker. The test scripts use pinned Garage 2.6.0, Valkey 9.2.2, Redis 8.6.3 and HAProxy 3.2.14 images. They create isolated containers with generated, bucket-scoped credentials. See setup requirements and CLI conventions in the [Garage quick start](https://github.com/deuxfleurs-org/garage/blob/main-v2/doc/book/quick-start/_index.md).

```sh
pnpm install --frozen-lockfile
node --test --test-concurrency=1 examples/local-proof/hybrid.test.mjs examples/local-proof/hybrid-http.test.mjs
```

| Complete serialized payload | Highest inline size in hybrid mode |
| --- | ---: |
| `FETCH`, `APP_ROUTE` | 64 KiB |
| `PAGES`, `APP_PAGE` | 128 KiB |
| `IMAGE` | 256 KiB |

Hybrid payloads above these boundaries and at or below 8 MiB use Garage. Valkey-only stores up to 2 MiB inline for every supported kind. The lab tests one byte below, exactly at and one byte above the boundaries. Large-object metadata uses a compact pointer containing an upload identity, byte count and SHA-256 digest. The upload is read back before publication. Atomic Valkey checks reject publication after the tag sequence, connection epoch or previous publication changes. After an object read, the handler checks metadata again before returning the bytes.

| Check | Observation |
| --- | --- |
| Placement and reuse | All five entry kinds replayed complete payloads across separate handler processes on Valkey and Redis. Inline operation used no S3 calls. Hybrid pointers stayed below 128 bytes and oversized writes were skipped. |
| Outage and recovery | The same Next.js standalone build served both modes. S3 transport loss preserved the inline hit. Valkey recorded the invalidation while S3 was down. After reconnection, both replicas served revision 80 and identical response digests. HAProxy admitted four held regenerations for the tested replica and returned 503 to the fifth request before it reached the origin. |
| Interrupted writes and reads | A dropped upload produced a miss. Invalidation while readback was in flight rejected publication. A racing writer kept the winning bytes, and an object read overlapping invalidation returned a miss. |
| Lifecycle and isolation | Each backend reclaimed three unreferenced blobs after simulated grace and real upload lease expiry. Repeat cleanup preserved a live read, fixture assets and manifests, a different object schema prefix, and separate app and environment entries. Releases shared the relevant invalidation while retaining independent values. |
| Roles and endpoint separation | Signed object operations, byte verification, HEAD, paginated LIST and DELETE passed within test roles. Cross-bucket writes and deletion were refused. A separate Garage runtime endpoint held its own objects. |
| Image round trips | The optimized IMAGE payload shape replayed inline and as an object, including its ETag and metadata. Missing objects, same-size corruption, expired metadata and entries over the size cap did not produce hits. |

On the recovered macOS ARM64 run with Valkey, the 256 KiB IMAGE wrote in 2.5 ms and read in 1.5 ms. One byte above the boundary took 47.0 ms to write and 44.4 ms to read. The 8 MiB ceiling took 85.0 ms to write and 40.5 ms to read. The corresponding Redis observations were 2.2/1.8 ms, 47.1/44.4 ms and 84.3/39.7 ms. These are individual timings through the process and S3 fixture relays. The thresholds are local trial defaults and the three-host workload in [#19](https://github.com/saeed-mosavat/next-infra/issues/19) owns resource comparisons and provider selection.

The endpoint test used independently provisioned local Garage buckets on one Docker daemon. Remote operator endpoints, TLS and long-term credentials, node loss, cross-host replication, deployment-scale origin load and persistent restore remain unverified. Redis compatibility is limited to the local adapter matrix. The unqualified late-render case before handler admission remains tracked separately. The actual asset publisher and release restore require the integrated release run.
