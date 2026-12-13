---
status: accepted
---
# Keep first-release cache integration configuration-only

For the first functional release (P0), teams install the handler package and configure Next.js and infrastructure while keeping existing business logic and native cache calls unchanged. This limits the integration surface while we measure what public hooks can guarantee. Document unsupported guarantees and defer optional application utilities to a [separate evaluation](../architecture/backlog.md#later-task--evaluate-optional-application-utilities-option-c).
