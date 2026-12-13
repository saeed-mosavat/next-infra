---
status: accepted
---
# Revalidate immutable deployment plans before applying them

A reviewer can approve changes in one CI stage while a later stage runs on another machine. Save a versioned, immutable plan containing the application and environment, configuration fingerprint, image digest, expected deployment state revision, proposed changes, capacity estimates, required permissions, secret references and toolkit version. Exclude secret values from plans, previews and diagnostics.

For reviewed plans verify the [approved digest](0034-artifact-trust.md) independently. At apply time, verify the target, inputs, current permissions and observed state under the [deployment safeguards](0017-deployment-safety.md). Recheck capacity and required references. Reject incompatible changes before mutation and require a new plan. Never silently rewrite the approved changes. A plan neither reserves resources nor confers authorization.

Allow trusted pipelines to plan and deploy in one unattended operation using the same validation, permission and confirmation rules. Preserve [controller-owned changes](0027-deployment-state.md#drift) during revalidation.
