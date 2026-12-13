---
status: proposed
---
# Separate native revalidation from confirmed invalidation

[Next can swallow write failures](https://github.com/vercel/next.js/blob/v16.5.1/packages/next/src/server/lib/incremental-cache/index.ts#L866-L874) and a late render can overwrite a newer revision. Keep basic ISR drop-in, but require a confirmed metadata commit and control over every relevant writer for the stronger guarantee. Where control is missing, bypass the affected outer cache for strict reads or declare that combination unsupported, subject to C10 and C12.
