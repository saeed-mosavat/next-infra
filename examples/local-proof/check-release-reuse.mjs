import assert from 'node:assert/strict'
import { httpReplica } from './http.mjs'

const replica = (name) => httpReplica(name, 'http://' + name + ':3000')
export const primary = { a: replica('a'), b: replica('release-b') }
const secondary = { a: replica('b'), b: replica('release-b-peer') }
const unrelated = replica('unrelated')
export const route = { page: '/app-isr/d03-release', fetch: '/fetch-probe/d03-release' }

async function observe(replica, family, release, revision) {
  const result = await replica.request(route[family], { capture: family === 'page' })
  assert.equal(result.status, 200, result.path + ' served by ' + replica.replica)
  assert.match(result.marker, new RegExp('^release-' + release + '/'))
  assert.equal(result.revision, revision, result.path + ' origin revision')
  if (family === 'page') assert.equal(result.body.includes('<output>'), release === 'b', 'release-specific HTML shape')
  return result
}

export async function assertReuse(release, revision) {
  const page = await observe(primary[release], 'page', release, revision)
  const reusedPage = await observe(secondary[release], 'page', release, revision)
  assert.equal(reusedPage.marker, page.marker, 'the second replica reuses the rendered page')

  const fetch = await observe(primary[release], 'fetch', release, revision)
  const reusedFetch = await observe(secondary[release], 'fetch', release, revision)
  assert.notEqual(reusedFetch.marker, fetch.marker, 'the second replica independently renders the dynamic route')
  assert.equal(reusedFetch.count, fetch.count, 'the second replica reuses the origin fetch')
  return { page: page.marker, fetchOriginCall: fetch.count }
}

export async function observeUnrelated() {
  const page = await observe(unrelated, 'page', 'a', 100)
  const fetch = await observe(unrelated, 'fetch', 'a', 100)
  return { page: page.marker, fetchOriginCall: fetch.count }
}
