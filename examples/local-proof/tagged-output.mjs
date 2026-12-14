import assert from 'node:assert/strict'
import { until } from '../framework-probes/probe/lab.mjs'
import { committed, receiptIds } from './invalidation.mjs'
import { published } from './workload.mjs'

export async function checkTaggedOutput({ a, b, origin, backend }) {
  const plan = [
    { family: 'app', kind: 'APP_PAGE', route: '/app-isr', operations: ['expire', 'max'] },
    { family: 'tagged-route', kind: 'APP_ROUTE', route: '/api/tagged-route-cache', operations: ['expire', 'max', 'route-path'] },
  ]
  const observations = []
  for (const { family, kind, route, operations } of plan) {
    for (const operation of operations) {
      const slug = `${family}-${operation}-qualification`
      const path = `${route}/${slug}`
      const tag = operation === 'route-path' ? `_N_T_${path}` : `price:${slug}`
      const existing = await backend.entries(kind)
      const first = await a.request(path)
      assert.equal(first.status, 200)
      assert.equal(first.revision, 100)
      await published(backend, kind, existing)
      assert.equal((await b.request(path)).marker, first.marker)
      assert.equal(await origin.calls(family, slug), 1)

      await origin.edit(slug)
      const before = await receiptIds(backend)
      const completed = await b.request(`/api/invalidate?slug=${slug}&operation=${operation}`, { method: 'POST' })
      assert.equal(completed.status, 200)
      const commit = await committed(backend, before, tag)
      const eligible = await a.request(path)
      const converged = operation === 'max' ? await until(async () => {
        const response = await a.request(path)
        return response.revision === 80 && response
      }, `${family} max tag to converge`, 2_000) : eligible
      assert.equal(converged.status, 200)
      assert.equal(converged.revision, 80, `${family} ${operation} after a verified tag commit`)
      assert.notEqual(converged.marker, first.marker)
      observations.push({ family, operation, first, completed, commit, eligible, converged,
        sourceCalls: await origin.calls(family, slug) })
    }
  }
  return observations
}
