---
status: accepted
---
# Separate infrastructure provisioning from application releases

Teams can choose independently for each supported component whether to connect an existing service or have the toolkit provision it. Deliver deployment to existing Kubernetes clusters before provisioning fresh Linux servers. Keep provisioning separate so routine application releases and rollbacks cannot inadvertently replace shared infrastructure.
