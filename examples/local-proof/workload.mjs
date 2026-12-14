import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { until } from '../framework-probes/probe/lab.mjs'

const cases = {
  pages: { path: '/pages-isr/', kind: 'PAGES' },
  app: { path: '/app-isr/', kind: 'APP_PAGE' },
  route: { path: '/api/route-cache/', kind: 'APP_ROUTE' },
  fetch: { path: '/fetch-probe/', kind: 'FETCH', rerenders: true },
}

export async function published(backend, kind, before) {
  if (!backend) return undefined
  return until(async () => (await backend.entries(kind)).find((key) => !before.includes(key)), `${kind} publication`)
}

export async function checkReuse({ a, b, origin, backend, candidate }) {
  const result = {}
  const run = randomUUID()
  const replicas = a.replica === b.replica ? [[a, b]] : [[a, b], [b, a]]
  for (const [family, spec] of Object.entries(cases)) {
    const directions = []
    for (const [first, second] of replicas) {
      const slug = `${run}-${family}-${first.replica.toLowerCase()}`
      const path = spec.path + slug
      const existing = await backend?.entries(spec.kind)
      const firstRead = await first.request(path)
      const publication = await published(backend, spec.kind, existing)
      const stored = publication && await backend.entry(publication)
      if (backend) assert.equal(stored?.kind, spec.kind)
      const sameReplica = await first.request(path)
      const secondRead = await second.request(path)
      for (const read of [firstRead, sameReplica, secondRead]) {
        assert.equal(read.status, 200, `${candidate} ${read.replica} ${path}`)
        assert.equal(read.revision, 100)
        assert.ok(read.marker?.startsWith(`release-a/${family}/${slug}/`), read.marker)
      }
      if (spec.rerenders) {
        assert.notEqual(firstRead.marker, sameReplica.marker, 'the outer page renders again')
        assert.notEqual(firstRead.marker, secondRead.marker, 'the peer renders its own outer page')
      } else {
        assert.equal(firstRead.marker, sameReplica.marker)
        if (backend) assert.equal(firstRead.marker, secondRead.marker)
        else if (first.replica !== second.replica) assert.notEqual(firstRead.marker, secondRead.marker)
      }
      const originCalls = await origin.calls(family, slug)
      assert.equal(originCalls, backend || first.replica === second.replica ? 1 : 2, `${candidate} ${family} origin calls`)
      if (family === 'pages') {
        const data = await second.request(`/_next/data/release-a/pages-isr/${slug}.json`)
        assert.equal(data.status, 200)
        assert.equal(data.marker, secondRead.marker)
      }
      let flight
      if (family === 'app') {
        const headers = { RSC: '1' }
        const redirect = await second.request(path, { headers })
        assert.equal(redirect.status, 307)
        const target = new URL(redirect.location, 'http://fixture.invalid')
        assert.equal(target.pathname, path)
        assert.ok(target.searchParams.has('_rsc'))
        const response = await second.request(target.pathname + target.search, { headers, capture: true })
        assert.equal(response.status, 200)
        assert.match(response.type, /^text\/x-component\b/)
        assert.ok(response.body.includes(secondRead.marker), 'App Flight reuses the rendered HTML marker')
        assert.equal(await origin.calls(family, slug), originCalls, 'Flight does not re-render at the origin')
        flight = { redirect: redirect.status, status: response.status, mediaType: response.type, sha256: response.sha256 }
      }
      directions.push({ firstRead, sameReplica, secondRead, originCalls, flight,
        publication: stored && { kind: stored.kind, lastModified: stored.lastModified,
          generation: stored.generation, cacheControl: stored.cacheControl } })
    }
    result[family] = directions
  }
  const slug = `no-store-${run}`
  const observations = [await a.request(`/fetch-probe/${slug}`), await b.request(`/fetch-probe/${slug}`)]
  assert.deepEqual(observations.map(({ count }) => count), [1, 2])
  result['no-store'] = observations
  return result
}
