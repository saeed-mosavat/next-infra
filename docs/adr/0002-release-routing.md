---
status: accepted
---
# Route requests by release from the first functional release

Old tabs may still need server code after a deployment, and two tabs sharing a cookie can run different builds. P0 will keep previous releases executable alongside the current release and route supported requests to their matching release, accepting extra capacity and operational complexity. Retained assets and a rolling deployment alone cannot satisfy this requirement.

## Scope

This advances release-aware delivery and D02 from P1 in specification 0.1 to P0. Keep rolling deployment coverage as a separate baseline. Only configured releases may receive traffic, and ambiguous mutations must never be replayed automatically.

## Retention and recovery

Default to one active release and up to two previous releases. Retire the oldest previous release when it reaches one hour since leaving active service or the count exceeds two, whichever comes first. Retain immutable assets independently for seven days by default. These limits are configurable and require validation under load. Operators can size retained releases independently of the active release.

Recover expired safe navigation by loading the current release with a bounded reload. Fail expired Server Actions and ambiguous mutations explicitly without automatic replay. A reload can lose unsaved state.

## Routing implementation

Use dynamically managed HAProxy maps first. Keep routing policy independent of proxy configuration so other proxies can implement the same contract. Reconsider a dedicated service only if experiments show a concrete gap. Signal precedence and detection of ambiguous requests remain open.
