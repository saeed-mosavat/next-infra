---
status: accepted
---
# Check shared tag generations on eligible lookups

Use authoritative tag generations and atomic updates so replicas can detect invalidations even after a disconnect. P0 accepts the cost of shared reads, disables default incremental memory caching where applicable, preserves request-local memoization and adds neither a persistent per-replica cache nor a Pub/Sub dependency. Protect invalidation history from eviction and enforce capacity limits, treating uncertain history as unsafe for reuse.

## Limits

Preserve the distinction between stale-while-revalidate and immediate expiry. A counter alone cannot describe which policy applies. A generation first observed at publication cannot establish when rendering began. Validate the algorithm per cache family through C05, C06, C10 and C12 before claiming write protection. [ADR 0001](0001-invalidation.md) defines the boundary for confirmed invalidation.
