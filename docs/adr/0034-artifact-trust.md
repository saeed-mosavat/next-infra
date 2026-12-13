---
status: accepted
---
# Bind plan approval to exact bytes and verify artifact origin

Revalidation catches changes to deployment conditions. It cannot establish that the submitted plan is what reviewers approved. In P0 protect saved plans in CI artifact storage and record the approved digest independently of the submitted plan. Before applying, compare the actual plan digest with that trusted approval. Reject a missing or mismatched approval on the reviewed path. Preserve the direct unattended path and all [apply-time checks](0032-saved-plans.md).

## Artifact verification

P0 requires immutable image digests, asset checksums, build provenance, SBOMs and registry integrity checks. Evaluate open-source signing tools before selecting an implementation. In P1 sign official toolkit release artifacts and support verification using configured identities or keys, including offline verification. Application teams own application image signing and deployment pipelines own release manifest signing. Make application signature enforcement configurable.

P1 strict plan verification requires a signature from a trusted identity in addition to the approved digest. Neither signatures nor approval bypass current permissions, release revocation or deployment safeguards.
