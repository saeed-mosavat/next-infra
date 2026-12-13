---
status: accepted
---
# Use standalone Valkey and Sentinel with primary reads

Use standalone Valkey locally, allow standalone or Sentinel for small installations, and use Sentinel for production HA. Read authoritative cache entries and invalidation state from the current primary to avoid replica lag. Defer Cluster until measured demand justifies sharding and multi-key operations have a tested slot design.

## Durability and recovery

Enable configurable persistence by default in production and allow local runs without it. [Sentinel uses asynchronous replication](https://valkey.io/topics/sentinel/), so promotion can lose an acknowledged invalidation even with persistence enabled.

When history is uncertain, quarantine affected cache namespaces across active and retained releases. Rebuild from authoritative application data with bounded concurrency, automating recovery only when it is safe. Successful reconnection alone cannot establish continuity. Test the [namespace recovery procedure](../architecture/delivery.md#operating-defaults) before claiming it excludes delayed writers.
