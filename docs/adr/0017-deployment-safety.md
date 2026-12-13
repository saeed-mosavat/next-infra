---
status: accepted
---
# Validate before activation and let operators initiate rollback

In P0, stop a failed rollout before switching traffic. After activation, report health failures and let an operator explicitly roll back to a verified release because reversing traffic can affect live sessions and application state. Defer automatic rollback and leave database migrations under application control.

## Deployment safeguards

Serialize deployment, activation, rollback and conflicting cleanup for each application and environment. Allow unrelated targets to proceed independently. After interruption, reconcile actual routing and release state before retrying and prevent a displaced worker from changing the current operation.

Block a demonstrated capacity shortfall by default and report the constraint and remedies. An explicit capacity override applies only to capacity checks. Never silently terminate retained releases to make room.

Validate configuration and capacity, verify the image and assets, start the incoming release, and require readiness and smoke tests before activation. Provide built-in checks without application changes and allow application-specific health endpoints and smoke tests. Monitor the result after activation.

## Routing revisions

Assign increasing revisions to routing configurations. Exclude an outdated proxy from the serving pool until it has synchronized. Report successful activation only after verifying that every proxy still receiving traffic serves the intended revision. If exclusion or convergence cannot be established, report an incomplete operation and reconcile observed traffic with the [authoritative record](0027-deployment-state.md). Never infer a successful switch from a write to the record alone.
