# Local release routing lab

This fixture runs four production standalone Next.js builds behind HAProxy for [issue #4](https://github.com/saeed-mosavat/next-infra/issues/4). Each build has its own native cache, build ID, deployment ID, immutable asset manifest and mutation counters. Release A starts active. A separate rolling frontend alternates A and B without release affinity. Both frontends establish forwarding metadata from their loopback HTTP connections. See the [validation evidence](../../docs/architecture/local-routing-results.md).

From the repository root, install the pinned browser driver and a compatible Chromium, then start and test the lab. Set `CHROMIUM` to an existing Chrome or Chromium executable to use that browser instead of installing one with Playwright.

```sh
npm --prefix examples/local-routing/browser ci
npm --prefix examples/local-routing/browser exec -- playwright-core install chromium
examples/local-routing/lab start
examples/local-routing/lab test
examples/local-routing/lab stop --volumes
```

The default `hybrid` profile exercises both routers in one application. Set `ROUTER_FIXTURE=pages` or `ROUTER_FIXTURE=app` for both `start` and `test` to run a standalone router profile. Start from a clean lab volume when changing profiles. Set `ROUTING_TRACE` to an absolute file path to append JSON Lines of selected request and response markers, mutation counts and retirement observations. Add `COMPOSE_PROJECT_NAME` and change `ROUTING_PORT`, `ROUTING_A_PORT`, `ROUTING_B_PORT` and `ROLLING_PORT` together to run an independent lab on another set of loopback ports.

To drive a transition or inspect the current lab state:

```sh
examples/local-routing/lab control status
examples/local-routing/lab control activate b
examples/local-routing/lab control activate a
```

HAProxy applies an atomic runtime-map revision. [HAProxy management API](https://www.haproxy.com/documentation/haproxy-configuration-manual/new/3-2r1/management/#commit-map) An atomic file replacement records the accepted revision for proxy restart. If a failure occurs between those two operations, `lab control reconcile` projects the durable revision into the proxy again. The test fault `lab control interrupt b` leaves a staged revision unpublished so proxy restart can demonstrate recovery of the previous revision.

Execution retention defaults to the two most recent prior releases for 3,600 seconds each. Assets have a separate 604,800-second window. HAProxy enforces both deadlines without a running controller. The shortened timing test uses optional `activate <release> <execution-seconds> <asset-seconds>` arguments. The asset origin in this lab is the release's standalone process. Its container remains up to serve immutable assets after execution routing expires.
