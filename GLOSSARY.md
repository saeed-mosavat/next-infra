# Multi-server Next.js hosting

Teams operate several copies of an application while users may still be interacting with earlier versions.

## Language

**Deployment configuration**:
The team's description of where an application should run, which services it needs and who provides them.
_Avoid_: Installation answers

**Deployment plan**:
A proposed set of changes for one application and environment based on the deployment configuration and observed state. Its assumptions can expire before it is applied.
_Avoid_: Deployment configuration

**Preview environment**:
A temporary, isolated deployment of an application for evaluating a proposed change.
_Avoid_: Prerelease

**External service**:
A dependency the team supplies and manages independently of the toolkit, even when it runs alongside the application.
_Avoid_: Remote service

**Detachment**:
Ending toolkit management of a service while preserving it as an external service.
_Avoid_: Uninstall, deletion

**Provisioning**:
Preparing the infrastructure that will host an application and its dependencies.
_Avoid_: Application rollout

**Release**:
A version of an application delivered as a unit with its matching assets and configuration.
_Avoid_: Pod, rollout

**Replica**:
One running copy of a release. Several replicas can share one failure domain.
_Avoid_: Independent server

**Activation**:
The point at which a release becomes the default destination for new visits.
_Avoid_: Startup

**Rollback eligibility**:
Whether a release can be restored with its required artifacts and compatible dependencies. A retired release can remain eligible.
_Avoid_: Retention status

**Rollback**:
Restoring a previous release as the default destination for new visits. It leaves application data changes in place.
_Avoid_: Database restore

**Active release**:
The release selected for new visits by default. A rollback can make an earlier release active again.
_Avoid_: Newest release

**Retained release**:
An earlier release still available to handle compatible requests. Keeping its assets alone does not keep it routable.
_Avoid_: Old assets

**Retired release**:
A release that no longer accepts new requests for execution. Its immutable assets can remain available.
_Avoid_: Deleted release

**Revoked release**:
A release an operator has permanently barred from serving requests and from rollback, even while its artifacts remain available.
_Avoid_: Retired release

**Cache warming**:
Requesting selected public routes before a release starts serving new visits so its first visitors can reuse generated content.
_Avoid_: Build seeding

**Tag generation**:
A revision of a cache tag that advances when the tag is invalidated. It lets a reader tell whether an entry predates a relevant invalidation.
_Avoid_: Release version

**Eligible lookup**:
A new server-side lookup for content the application permits sharing. It excludes requests already in progress and responses reused by a browser.
_Avoid_: Next page view

**Stale entry**:
An entry that needs refreshing but may still be served under its freshness policy.
_Avoid_: Expired entry

**Expired entry**:
An entry that is no longer eligible to serve even if its contents are still available.
_Avoid_: Stale entry
