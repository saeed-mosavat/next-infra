---
status: accepted
---
# Ship hybrid runtime cache storage in the first release

Use Valkey for authoritative metadata, tags, coordination and small values, with S3-compatible storage for large payloads in P0. This reduces pressure on memory for large entries at the cost of extra network calls, partial failures and orphan cleanup. The reference release must demonstrate both stores working together.

## Compatibility and isolation

Qualify a pinned Redis version and topology in P0 only if the same provider passes the shared contracts without substantial extra work. Otherwise defer Redis and document the gap.

Allow several applications and environments to share infrastructure. Isolate values and object references by application, environment, release, schema and cache family. Scope invalidation to the application and environment, propagating only across affected compatible releases. Use separate credentials and access policies, document shared capacity limits and recommend separate instances where stronger isolation is required.

## Automatic placement

In P0, choose where to store each complete payload using its Next.js entry kind and serialized size. Ship built-in defaults with hard limits on inline size and total entry size. Users need no placement settings or wizard answers. Select the numeric defaults from measurements before release. Defer per-kind overrides and custom placement rules to later versions.

## Open choices

Decide whether installations may omit object storage and how to handle object storage outages. Runtime payloads and retained release assets have independent lifecycles.
