# Object storage selection

13 December 2026 · [Accepted requirements](../adr/0011-object-storage-portability.md) · All integrations Planned. This is a source review. No operator workload, failover or resource measurements have run.

## Accepted trial order

Under [ADR 0011](../adr/0011-object-storage-portability.md), test Garage first for the three-server lab. Maintain one provisioned implementation in P0 alongside the external S3 path. Compare SeaweedFS before selecting a default if Garage cannot meet the contract or operators require a permissively licensed storage server. This revisits the SeaweedFS preference in specification §5.1. No change to the Apache-2.0 license for original toolkit code is proposed. Review third-party distribution obligations before bundling any server.

| Candidate and upstream evidence | Operational fit and limitation |
|---|---|
| Garage [2.6.0 stable](https://git.deuxfleurs.fr/Deuxfleurs/garage/releases), 24 Nov 2026, [AGPL-3.0](https://git.deuxfleurs.fr/Deuxfleurs/garage/src/tag/v2.6.0/src/garage/Cargo.toml) | [Upstream](https://garagehq.deuxfleurs.fr/) advertises 1 GB RAM and 16 GB disk. This excludes our other services and workload. [S3 differences](https://garagehq.deuxfleurs.fr/documentation/reference-manual/s3-compatibility/) include missing bucket policies, limited lifecycle support and no bucket versioning. Use separate buckets and scoped keys. Test publication visibility across nodes. |
| SeaweedFS [4.57](https://github.com/seaweedfs/seaweedfs/releases/tag/4.57), 7 Dec 2026, [Apache-2.0](https://github.com/seaweedfs/seaweedfs/blob/4.57/LICENSE) | [S3 API](https://github.com/seaweedfs/seaweedfs/wiki/Amazon-S3-API) covers core operations. [Production topology](https://github.com/seaweedfs/seaweedfs/wiki/Production-Setup) requires planning for master quorum, volume replicas, filers, gateways and durable filer metadata. Measure per-bucket volume allocation. Review [gateway advisory](https://github.com/seaweedfs/seaweedfs/security/advisories/GHSA-g96f-g546-47xf) against the exact build and configuration. Do not infer a fix from a higher version number. |
| RustFS [1.0.7](https://github.com/rustfs/rustfs/releases/tag/1.0.7), 26 Nov 2026, [Apache-2.0](https://github.com/rustfs/rustfs) | [Hardware guide](https://docs.rustfs.com/en/installation/requirement/checklists/hardware-selection) distinguishes single-node tests from production guidance of 4+ nodes and 64 GB+ memory. Poor match for the proposed lab. Evaluate [S3 coverage](https://docs.rustfs.com/en/reference/s3-compatibility) on existing installations if requested. |
| Ceph RGW [21.2.0 and 20.2.5 release lines](https://docs.ceph.com/en/latest/releases/), [mostly LGPL with exceptions](https://github.com/ceph/ceph/blob/main/COPYING) | Prefer existing [Ceph clusters](https://docs.ceph.com/en/latest/radosgw/). Operating a new storage cluster adds more moving parts than a gateway alone. Verify [S3 headers and permissions](https://docs.ceph.com/en/latest/radosgw/s3/) with the chosen client. |
| [MinIO Community](https://github.com/minio/minio), AGPL-3.0, archived 25 Apr 2026 | Existing installations remain a P1 contract target. Require an isolated, operator-supplied endpoint and record its actual build and maintenance arrangements. Do not provision an archived image. Passing the contract establishes API behavior only. |

## Common contract

Configure endpoint, region, TLS trust, path style, bucket, prefix, credential reference, deadlines and retry budgets per role. Exercise signed PUT, GET, HEAD, paginated LIST and idempotent DELETE within authorized roles. Verify bytes by application checksum. Treat ETags as opaque. Avoid reliance on provider lifecycle features, object ACLs, versioning or cross-service transactions. Test the actual client defaults, including checksums. Keep administration private, review current advisories and verify denial of anonymous access and cross-role writes before qualification.

| Storage role | Access and lifecycle | Failure test |
|---|---|---|
| Runtime cache | Handler reads and writes payloads. Scope cleanup to the cache bucket and unreferenced objects past the grace window. | Keep invalidation working and bound regeneration during an outage. |
| Immutable assets | Publisher writes release-scoped objects. Gateway reads. Cleanup honors live references and retention. | Block activation on missing assets. Report missing live assets as an integrity incident. |
| Release manifests | Publisher writes immutable records. Deployment tooling reads and verifies them. Retain records needed for rollback. | Refuse an unverifiable switch. Keep serving the last verified routing configuration. |

## Qualification experiment

Repeat C13 with three isolated buckets on one endpoint, then separate endpoints. Try removing one credential and disabling one endpoint, then interrupt the whole shared installation. Assert cache cleanup cannot delete assets or manifests. Verify a new release through every serving endpoint before activation, including during replication lag. Rehearse rollback and restore.

Compare identical application workloads against the Valkey-only baseline. Record idle and peak memory per process, CPU, disk use, object request count, p95/p99 latency, recovery time and error rates. Repeat under node loss with one active and two retained releases. Use identical hardware and replication targets. Publish headroom and failed cases before selecting a reference provider.
