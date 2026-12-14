import assert from 'node:assert/strict'
import { until } from '../framework-probes/probe/lab.mjs'

export async function checkOriginBudget({ gateway, gates, origin }) {
  const replicas = ['a', 'b']
  const ceiling = 4
  const slots = replicas.flatMap((replica) => Array.from({ length: ceiling }, (_, index) => ({
    replica, slug: `origin-budget-${replica}-${index}`,
  })))
  const request = (replica, slug) => gateway.request(`/fetch-probe/${slug}`, {
    headers: { 'X-Proof-Replica': replica },
  })
  const releases = []
  let inFlight = []
  let excess
  try {
    await Promise.all(replicas.map((replica) => gates[replica].disconnect()))
    for (const { slug } of slots) releases.push(await origin.pause(slug))
    inFlight = slots.map(({ replica, slug }) => request(replica, slug).catch((error) => ({ error: error.name })))
    await until(async () => {
      const observed = await Promise.all(slots.map(({ slug }) => origin.calls('fetch', slug)))
      return observed.every((count) => count === 1)
    }, 'four active origin calls per replica', 2_000)

    excess = await Promise.all(replicas.map(async (replica) => {
      const slug = `origin-budget-${replica}-excess`
      const response = await request(replica, slug)
      assert.equal(response.status, 503, `${replica} stops admitting work at the queue deadline`)
      assert.equal(await origin.calls('fetch', slug), 0, `${replica} excess request never reached the origin`)
      return { replica, status: response.status, ms: response.ms }
    }))
  } finally {
    try { await Promise.all(releases.map((release) => release())) }
    finally {
      await Promise.all(inFlight)
      await Promise.all(replicas.map((replica) => gates[replica].restore()))
    }
  }
  const completed = await Promise.all(inFlight)
  for (const response of completed) {
    assert.equal(response.status, 200)
    assert.equal(response.revision, 100)
  }
  for (const { slug } of slots) assert.equal(await origin.calls('fetch', slug), 1)
  return { configuredPerReplica: ceiling, observedPerReplica: { a: ceiling, b: ceiling },
    admitted: completed.length, queuedRequests: excess }
}
