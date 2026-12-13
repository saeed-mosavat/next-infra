---
status: accepted
---
# Keep monitoring optional and diagnostics local by default

Applications must start and serve traffic without a monitoring backend. P0 includes structured integration and deployment logs, cache hit, miss and backend error counters, and private replica and release diagnostics. Provide `doctor` for preflight checks, `status` for current health and `releases` for deployment history. Identify unavailable measurements explicitly and keep test-only response identifiers out of production.

## P1 integrations

Offer an optional self-hosted Prometheus, Grafana OSS and OpenTelemetry profile or connect to existing systems. Support optional Loki and Tempo backends for centralized logs and traces. Supply independently importable dashboards and configurable Prometheus alert rules. Operators control thresholds and notification destinations. Alerts cannot initiate rollback.

## Data boundary

Do not build a maintainer analytics or automatic crash reporting service. Use GitHub feedback, public package statistics where available and reports that operators explicitly choose to share after redaction. Export operational data only to destinations configured by the operator. Restrict diagnostic access, redact sensitive data before export and avoid unbounded metric labels such as raw URLs, keys, tags and user IDs. Monitoring failures must have bounded resource costs.
