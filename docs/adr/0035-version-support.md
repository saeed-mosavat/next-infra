---
status: accepted
---
# Ship pinned defaults and qualify overrides explicitly

Start with the latest patched supported stable Next.js 16.x and Node.js 26 LTS, verifying upstream status and exact patches during #2 and before release. Prioritize security fixes. Target the current stable Next.js major for qualification and mark new majors Experimental while testing. Maintain a previously qualified prior major while upstream maintains it and usage justifies the work. Monitor canary without blocking releases. Qualify only explicitly tested, supported Node.js LTS versions.

Publish exact versions and topologies, announce removals and document migrations. End production qualification at upstream end of life and allow emergency withdrawal for unsafe versions. Never automatically upgrade framework majors.

## Infrastructure versions

Default to pinned, tested infrastructure artifacts. Explicit overrides trigger compatibility checks and warnings. Use [the support vocabulary](../../nextjs-selfhosting-project-spec.md#51-provider-support-policy) for the actual combination. Withhold qualification from untested combinations and block known incompatible or unsafe configurations. Application deployment never upgrades dependencies implicitly. See [ADR 0004](0004-provisioning-boundary.md#infrastructure-upgrades).
