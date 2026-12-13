---
status: accepted
---
# Keep release routing behind a replaceable public entry point

In P0, use HAProxy as the reference release router, either directly facing clients or behind the team's existing ingress. The second path adds a network hop but lets operators retain their TLS endpoint and public routing while both paths use the same release policy. Deploy HAProxy inside Kubernetes by default and document the integration contract for externally operated HAProxy.

## Delivery scope

- P0 supports HTTP for local development, existing TLS termination and operator-supplied certificates. Provide DNS setup instructions and read-only resolution and connectivity checks.
- P0 disables dynamic HTTP response caching by default. Preserve streaming and immutable asset cache headers. Provide configurable request rates, body limits, timeouts and trusted proxy boundaries. Sanitize forwarded headers.
- P1 adds cert-manager integration for Let's Encrypt and internal certificate authorities. Spread redundant HAProxy replicas across independent nodes behind a redundant entry point in the production HA profile.
- Defer automated external HAProxy provisioning, DNS changes and advanced proxy caching. Qualify alternative direct release routers against the same behavior before advertising support.
