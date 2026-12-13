---
status: accepted
---
# Keep public reads available during cache outages

In P0, treat unavailable shared reads as misses only for public, recomputable content. Bound retries, timeouts and concurrent regeneration to protect the origin, expose failures through diagnostics and avoid independent local fallback caches. Reconnect automatically, but require evidence of a committed invalidation before reporting success and keep suspect entries out of service until their freshness can be established or they are replaced.
