---
status: accepted
---
# Isolate release content and share relevant invalidations

Each release owns its cached values, including fetch results, so a change in rendering or data shape cannot break another release. Scope entries by application, environment, cache family, schema and release, while propagating relevant invalidations across affected releases of the same application and environment. Accept cold starts and extra storage for now, deferring cross-release fetch reuse until compatibility can be declared explicitly.

## Warming and retirement

Offer optional, concurrency-limited warming of explicitly selected public routes before activation in P1. Require evidence that late warmers cannot publish obsolete content as fresh before supporting a route.

Keep cache namespaces available throughout active and retained service, subject to normal expiry and invalidation. Automatically reclaim retired namespaces after a configurable grace period. Protect reactivated releases, shared invalidation history, live payload references, static assets and rollback artifacts from this cleanup.
