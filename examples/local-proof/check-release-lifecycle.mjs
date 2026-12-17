import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { observeValkey } from './backend.mjs'
import { assertReuse, observeUnrelated, primary, route } from './check-release-reuse.mjs'
import { httpReplica } from './http.mjs'
import { until } from '../framework-probes/probe/lab.mjs'

const require = createRequire(new URL('../framework-probes/package.json', import.meta.url))
const cache = require('redis').createClient({ url: 'redis://valkey:6379' })
const backend = observeValkey(cache, 'local-proof')
const gateway = httpReplica('gateway', 'http://gateway:8080')
const origin = httpReplica('origin', 'http://origin:9000')
const maintenance = httpReplica('maintenance', 'http://maintenance:9001')
const slug = 'd03-release'
const imagePath = '/_next/image?' + new URLSearchParams({ url: '/api/image-source?slug=' + slug, w: 64, q: 75 })

async function control(replica, path, method = 'GET') {
  const response = await replica.request(path, { method })
  assert.equal(response.status, 200, path + ' returned ' + JSON.stringify(response.json))
  return response.json
}

const activate = (release) => control(maintenance, '/transition?action=activate&release=' + release, 'POST')
const retire = (release) => control(maintenance, '/transition?action=retire&release=' + release, 'POST')
const hint = (release) => ({ 'X-Deployment-Id': 'release-' + release })

async function list(release) {
  const owner = createHash('sha256').update('release-' + release).digest('hex')
  return (await backend.entries()).filter((key) => key.split(':')[3] === owner).sort()
}

async function invalidate(release, revision) {
  const before = (await backend.receipts()).length
  await control(origin, '/control/edit?' + new URLSearchParams({ slug, revision }), 'POST')
  const response = await gateway.request('/api/invalidate?' + new URLSearchParams({ operation: 'expire', slug }),
    { method: 'POST', headers: hint(release) })
  assert.equal(response.status, 200)
  assert.equal(response.backend, release)
  assert.equal(response.json.dispatched, true)
  await until(async () => (await backend.receipts()).length > before, 'a primary invalidation receipt')
}

async function observeImage(replica, release) {
  const response = await replica.request(imagePath, { headers: { Accept: 'image/webp' } })
  assert.equal(response.status, 200)
  assert.equal(response.type, 'image/webp')
  assert.ok(response.etag)
  if (replica === gateway) assert.equal(response.backend, release)
  return response.sha256
}

async function sourceCalls(release) {
  const source = release === 'a' ? slug : slug + '-alternate'
  return (await control(origin, '/control/calls?' + new URLSearchParams({ family: 'image', slug: source }))).count
}

async function imageReuse(release) {
  const hash = await observeImage(gateway, release)
  const peer = httpReplica('peer', 'http://' + (release === 'a' ? 'b' : 'release-b-peer') + ':3000')
  await until(async () => {
    for (const key of await list(release)) {
      if (!key.includes(':IMAGE:')) continue
      const entry = await backend.entry(key)
      if (entry && createHash('sha256').update(entry.data.buffer).digest('hex') === hash) return true
    }
    return false
  }, 'a committed release-specific IMAGE entry')
  assert.equal(await observeImage(peer, release), hash)
  assert.equal(await sourceCalls(release), 1, 'a different replica reused the optimized image')
  return hash
}

async function observeAsset(asset) {
  if (!asset) {
    const page = await primary.a.request(route.page, { capture: true })
    asset = page.body.match(/src="(\/_next\/static\/[^"?]+)[^"]*"/)?.[1]
    assert.ok(asset, 'fixture serves an immutable asset')
  }
  const result = await gateway.request(asset, { headers: hint('a') })
  assert.equal(result.status, 200)
  assert.equal(result.backend, 'a')
  return { path: asset, hash: result.sha256 }
}

async function prepare() {
  const originalA = await assertReuse('a', 100)
  const originalB = await assertReuse('b', 100)
  const unrelated = await observeUnrelated()
  assert.notEqual(originalA.fetchOriginCall, originalB.fetchOriginCall, 'releases generate their own fetch entry')
  assert.notEqual(originalA.fetchOriginCall, unrelated.fetchOriginCall, 'environments generate their own fetch entry')

  const a = await imageReuse('a')
  await activate('b')
  const b = await imageReuse('b')
  assert.notEqual(a, b, 'the same image path has different release bytes')
  await invalidate('a', 80)
  const afterA = { a: await assertReuse('a', 80), b: await assertReuse('b', 80) }
  assert.notEqual(afterA.a.fetchOriginCall, afterA.b.fetchOriginCall)
  assert.deepEqual(await observeUnrelated(), unrelated)

  await activate('a')
  assert.equal(await observeImage(gateway, 'a'), a)
  assert.equal(await sourceCalls('a'), 1, 'rollback reused release A image bytes')
  await invalidate('b', 60)
  const afterB = { a: await assertReuse('a', 60), b: await assertReuse('b', 60) }
  assert.notEqual(afterB.a.fetchOriginCall, afterB.b.fetchOriginCall)
  assert.deepEqual(await observeUnrelated(), unrelated)
  const asset = await observeAsset()

  await activate('b')
  await retire('a')
  const beforeGrace = await control(maintenance, '/status')
  const retiredRequest = await gateway.request(route.page, { headers: hint('a') })
  assert.equal(retiredRequest.status, 410)
  assert.ok((await list('a')).length, 'entries remain in the grace interval')
  assert.deepEqual(beforeGrace.jobs[0].attempts, [])
  await activate('a')
  const skipped = await until(async () => {
    const status = await control(maintenance, '/status')
    return status.jobs[0].attempts[0]
  }, 'queued cleanup after reactivation')
  assert.equal(skipped.outcome, 'superseded')
  assert.deepEqual(await assertReuse('a', 60), afterB.a, 'reactivation preserved the existing cache')

  await activate('b')
  const retirement = await retire('a')
  assert.deepEqual(retirement.jobs[1].attempts, [])
  return { originalA, originalB, afterA, afterB, unrelated, asset, images: { a, b },
    tag: await backend.tag('price:' + slug), receipts: (await backend.receipts()).length,
    bKeys: await list('b'), reactivatedCleanup: skipped, retirement: retirement.jobs[1].retirement }
}

async function verify(before) {
  const status = await control(maintenance, '/status')
  const job = status.jobs[1]
  assert.deepEqual(job.retirement, before.retirement)
  const automatic = job.attempts[0]
  assert.equal(automatic.outcome, 'swept')
  assert.ok(automatic.observedAt - job.retirement.retiredAt >= status.graceMs)
  assert.ok(automatic.removed > 0)
  assert.deepEqual(await list('a'), [])
  assert.deepEqual(await list('b'), before.bKeys)
  assert.deepEqual(await backend.tag('price:' + slug), before.tag)
  assert.equal((await backend.receipts()).length, before.receipts)
  assert.deepEqual(await observeAsset(before.asset.path), before.asset)
  assert.deepEqual(await list('a'), [], 'serving a retained asset does not warm retired application caches')
  assert.deepEqual(await observeUnrelated(), before.unrelated)
  const repeated = await control(maintenance, '/retry', 'POST')
  assert.equal(repeated.jobs[1].attempts[1].removed, 0)
  assert.deepEqual(await list('b'), before.bKeys)

  await activate('a')
  const cold = await assertReuse('a', 60)
  assert.notEqual(cold.page, before.afterB.a.page)
  assert.ok(cold.fetchOriginCall > before.afterB.a.fetchOriginCall)
  assert.deepEqual(await assertReuse('b', 60), before.afterB.b)
  assert.equal(await observeImage(gateway, 'a'), before.images.a)
  assert.equal(await sourceCalls('a'), 2, 'the cleaned image regenerated from its release source')
  return { automatic, repeated: repeated.jobs[1].attempts[1], cold, active: 'a', asset: before.asset }
}

cache.on('error', (error) => console.error(error))
await cache.connect()
try {
  const [phase, serialized] = process.argv.slice(2)
  const result = phase === 'prepare' ? await prepare() : await verify(JSON.parse(serialized))
  console.log(JSON.stringify(result))
} finally {
  await cache.close()
}
