import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { until } from '../framework-probes/probe/lab.mjs'
import { published } from './workload.mjs'

export async function checkTimedPages({ a, b, origin, backend }) {
  const slug = 'timed-' + randomUUID()
  const path = `/pages-expiring/${slug}`
  const dataPath = `/_next/data/release-a${path}.json`
  const existing = await backend.entries('PAGES')
  const fallback = await a.request(path, { capture: true })
  assert.equal(fallback.status, 200)
  assert.match(fallback.body, /data-proof-fallback="true"/)

  const data = await a.request(dataPath)
  assert.equal(data.revision, 100)
  await published(backend, 'PAGES', existing)
  const firstHtml = await b.request(path)
  assert.equal(firstHtml.marker, data.marker)
  assert.equal(firstHtml.revision, 100)
  assert.equal(await origin.calls('pages', slug), 1)

  await origin.edit(slug)
  await sleep(2_100)
  const expired = await b.request(path)
  assert.ok([100, 80].includes(expired.revision))
  const refreshed = await until(async () => {
    const response = await b.request(path)
    return response.revision === 80 && response
  }, 'timed Pages HTML to reach revision 80', 2_000)
  const refreshedData = await a.request(dataPath)
  assert.equal(refreshedData.revision, 80)
  assert.equal(refreshedData.marker, refreshed.marker)
  const sourceCalls = await origin.calls('pages', slug)
  assert.equal(sourceCalls, 2)
  return { fallback: fallback.status, firstHtml, data, expired, refreshed, refreshedData, sourceCalls }
}
