---
status: accepted
---
# Share one S3 integration across independently configured storage roles

Prioritize low resource use on modest servers and keep provider-specific setup outside application code. Allow runtime payloads, immutable assets and release manifests to share one installation with separate buckets, credentials and lifecycles or use separate endpoints. A shared installation reduces operational cost but can fail across all three roles at once, so verify failure behavior for each role independently.

The [provider comparison](../architecture/object-storage.md) proposes candidates for testing. Provider selection remains open.
