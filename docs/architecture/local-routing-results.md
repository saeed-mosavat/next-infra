# Local release routing evidence

[Issue #4](https://github.com/saeed-mosavat/next-infra/issues/4) exercises the release-routing portions of D01–D03 from the [validation plan](validation.md#d01d03-browser-continuity-in-p0) and [ADR 0002](../adr/0002-release-routing.md). The earlier [two-build requests](framework-probe-results.md#two-build-requests) provide direct controls. Build variants use native caching on separate container filesystems.

## Reproduction

Run the [local routing lab](../../examples/local-routing/README.md). The evidence run uses Next.js 16.5.1, React 19.3.1, Node.js 26.15.0, pnpm 12.4.2, HAProxy 3.2.14 and Playwright Core 1.58.2. The Compose file and Dockerfile pin the Node.js and HAProxy base image manifests. The pnpm workspace lockfile and the browser fixture lockfile pin dependencies. The release IDs `a`–`d` use build IDs `build-a`–`build-d` and deployment IDs `deployment-a`–`deployment-d`.

## Direct proxy checks

- Both loopback frontends stripped supplied `Forwarded` and `X-Forwarded-*` values. The ordinary POST endpoint observed the proxy-selected client address, HTTP scheme and original Host with its port.
- A hintless visit selected `release_a` at the initial revision. Unknown and conflicting hints returned 409 without a selected execution backend. Four recognized ambiguous mutation requests returned 409 and left both counters unchanged.
- Both Pages data IDs returned 200 and their own `pageProps.release`. The same URLs returned 404 when sent directly to the other build. The separate rolling frontend selected A and returned 200, then selected B for A's data and returned 404.
- Both deployment IDs returned 307 for an RSC request lacking `_rsc`, followed by 200 with `text/x-component` and the matching release render marker through the same backend.
- A validated deployment query selected the matching owner of a shared asset. The unique manifest selected B's release-specific script without a query. Both responses matched the manifest SHA-256. A shared path without an affinity hint and an asset path owned by a different explicit release both returned 404.
- A→B→C→D left `release_d` active and B/C executing retained requests. A execution returned 409 while the previously published A asset returned 200. Staging a revision that would activate A and restarting HAProxy preserved D and the retirement decision. The first successful readiness response after restart came from `release_d`. With the controller stopped, a three-second execution window expired while the asset remained available, then a six-second asset window expired independently.

## Browser runs

Browser evidence was collected on macOS arm64 with Google Chrome 158.0.8127.108, host Node.js 22.23.2, Docker 29.8.1 and Compose 5.5.1. Each test run used four Next.js standalone containers. A and B tabs shared a browser context and a cookie. The browser made the Pages JSON and Flight requests during actual Next.js navigation and link prefetch. Cold script requests used a deployment query for retained A and a unique manifest entry for retained B after rollback. Each retained tab also loaded a previously unrequested Next.js chunk from its own release. The emitted module returned the matching release marker, and the hash of each script matched its release manifest.

| Profile | Tests passed | Pages prefetch and navigation | App prefetch and Flight | Hydrated action | Plain form on retained release |
| --- | ---: | --- | --- | --- | --- |
| Pages | 8 | Pass | Outside this profile | Outside this profile | Outside this profile |
| App | 10 | Outside this profile | Pass | Pass | Unsupported |
| Hybrid | 12 | Pass | Pass | Pass | Unsupported |

Recorded requests, selected backends and counters are in the [Pages trace](../../examples/local-routing/evidence/pages.jsonl), [App trace](../../examples/local-routing/evidence/app.jsonl) and [hybrid trace](../../examples/local-routing/evidence/hybrid.jsonl).

Across activation and rollback each tested Pages response carried the matching build ID and rendered release. The App requests carried `RSC: 1`, their tab's `X-Deployment-Id` and `_rsc`, and returned 200 `text/x-component` from the tab's release. Hydrated actions made four successful submissions across the two directions with action counters moving from `(0,0)` to `(2,2)`. A lost response reset the browser request after B committed. B increased to three total action mutations and the browser made one attempt. A request with a recognized action ID and expired deployment was refused at HAProxy with 409 and zero additional mutations.

The JavaScript-disabled forms and ordinary browser form posts sent the same relevant shape: a same-origin `multipart/form-data` submission with no deployment, action or Flight header. The retained form request selected the active backend. Next.js returned 409 and left both action counters unchanged in these fixtures. Ordinary API POST returned 200 and incremented only the active release's ordinary counter in both directions. The proxy cannot guarantee release affinity for these unhinted plain forms.

Retiring A caused its next Pages and App navigations to receive 409, each followed by exactly one full document request to D. The local unsaved input value was lost. Injecting conflicting selectors into the retained B tab also produced 409 and exactly one full document request to D in both routers. This check covers the bounded test schedule. The fixture keeps each standalone process running to serve its assets after HAProxy retires its execution routes. The proof covers local map recovery and one HAProxy instance. Kubernetes, replica failure and durable cross-host release storage remain outside this lab.
