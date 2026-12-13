---
status: accepted
---
# Keep native image optimization with selectable cache storage

Target shared native image caching in P0 for combinations that pass compatibility tests. Keep native local image caching independently selectable so teams can disable shared image storage while retaining shared page and data caches. Isolate optimized images by release because the same source URL can serve different bytes after deployment.

## Scope

This advances shared image qualification from P1 in specification §5.1. Defer the optional imgproxy integration and evaluation of cross-release reuse for immutable, content-addressed sources. See the [image test plan](../architecture/validation.md#native-image-caching).
