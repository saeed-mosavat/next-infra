---
status: accepted
---
# Separate native revalidation from confirmed invalidation

[Next can swallow write failures](https://github.com/vercel/next.js/blob/v16.5.1/packages/next/src/server/lib/incremental-cache/index.ts#L866-L874) and a late render can overwrite a newer revision. Keep basic ISR drop-in, but require a confirmed metadata commit and control over every relevant writer for the stronger guarantee. In P0, declare stronger guarantees unsupported wherever the public hooks lack that control. Verify each claim with C10 and C12. Application-level helpers remain deferred under [ADR 0005](0005-configuration-only.md).
