---
status: accepted
---
# Separate installation exceptions from production qualification

Existing infrastructure can lack safeguards required by the production profile. Use secure defaults and allow an operator to acknowledge explicitly permitted exceptions for installation. Report every exception through `doctor` and withhold production qualification while any exception remains.

Always enforce secret redaction, release integrity and protection against accidental public exposure of internal services. Neither an exception nor a capacity override can bypass these checks.

## Recording exceptions

Declare repeatable exceptions in deployment configuration so reviewers and CI see the same decision. Allow narrowly scoped temporary acknowledgements during interactive setup only. Each exception names a check, reason and expiration date. Show exceptions in previews and `doctor`. Revalidate expired exceptions and require a new acknowledgement if the check still fails. Never accept a blanket bypass.
