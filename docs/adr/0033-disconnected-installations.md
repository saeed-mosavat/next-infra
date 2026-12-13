---
status: accepted
---
# Mirror dependencies by deployment profile

A complete bundle for every supported combination would duplicate artifacts and increase maintenance. In P0 generate a versioned inventory of the selected profile's direct and transitive infrastructure dependencies. Include npm packages, OCI images, charts, deployment tools and supporting artifacts with sources, versions and integrity digests. Application teams supply their own application dependencies.

In P1 provide commands to list, mirror and verify inventory contents against operator-managed repositories. Supply offline instructions and test installation and deployment with outbound internet access disabled. Document coverage per tested profile. A successful inventory export alone establishes no disconnected installation claim.
