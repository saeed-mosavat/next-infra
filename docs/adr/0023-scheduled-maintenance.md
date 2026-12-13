---
status: accepted
---
# Enforce routing expiry independently of scheduled maintenance

P0 requires no permanent management controller. Enforce expiry at the proxy even if the CLI has exited and maintenance runs late. Use Kubernetes CronJobs or equivalent scheduled tasks for retirement housekeeping and reclamation. The CLI reconciles interrupted deployments under [ADR 0017](0017-deployment-safety.md).

This keeps installation small at the cost of delayed reclamation. Cleanup must recheck current ownership and live references before deleting anything. Revisit a controller only if experiments establish a gap.

## One maintenance workflow

Use the same idempotent maintenance commands for manual runs, CI and scheduled execution. Enable CronJobs by default on toolkit-managed Kubernetes installations. Allow operators to supply their own scheduler instead. Compose supports a manual run or scheduled container.

Provide a read-only preview. Under the deployment lock, recheck ownership, retention and references before reclaiming retired release resources, runtime namespaces, orphaned payloads, expired assets and rollback artifacts. Report abandoned deployment resources for inspection. Repeating an interrupted run must preserve external resources and reactivated releases.
