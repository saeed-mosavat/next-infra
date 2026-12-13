---
status: accepted
---
# Keep public reads available during cache outages

In P0, treat unavailable shared reads as misses only for public, recomputable content. Bound retries, timeouts and concurrent regeneration to protect the origin, expose failures through diagnostics and avoid independent local fallback caches. Reconnect automatically, but require evidence of a committed invalidation before reporting success and keep suspect entries out of service until their freshness can be established or they are replaced.

## When only the invalidating replica loses connectivity

If a mutation succeeds but its invalidation never reaches shared metadata, connected peers may still serve an old value. P0 keeps configuration-only adoption and accepts this limitation. Surface failed or unknown commits in diagnostics, identify the affected operations in the support matrix and withhold the stronger guarantee under [ADR 0001](0001-invalidation.md). This exception does not cover lost freshness after a confirmed healthy commit.

Use C12 to reproduce the gap. In P1, consider an opt-in application helper for measured gaps under [ADR 0005](0005-configuration-only.md).

## Regeneration limits

Keep bounded regeneration for P0 and report which operations and replicas each limit covers. Defer the choice of a deployment-wide origin budget to P1. Use C11 and C12 to measure aggregate demand across autoscaling, overlapping releases and cache outages before choosing a mechanism.
