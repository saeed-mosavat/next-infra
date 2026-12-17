import assert from 'node:assert/strict'
import { cp, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fixtureOrigin, processLog, until, vacantPort } from '../framework-probes/probe/lab.mjs'
import { build, project } from './build.mjs'
import { backend, garage, objectRelay, proofGateway, s3 } from './hybrid-lab.mjs'
import { httpReplica } from './http.mjs'

async function start(test, work, name, env) {
  const directory = join(work, name)
  await cp(join(project, '.next', 'standalone'), directory, { recursive: true, verbatimSymlinks: true })
  const application = join(directory, 'examples/framework-probes')
  await cp(join(project, '.next', 'static'), join(application, '.next', 'static'), { recursive: true })
  const port = await vacantPort()
  const server = processLog(process.execPath, ['server.js'], {
    cwd: application, env: { ...env, PORT: String(port), HOSTNAME: '0.0.0.0' },
  })
  test.after(server.stop)
  const replica = httpReplica(name, `http://127.0.0.1:${port}`)
  await until(async () => {
    server.check()
    try { return (await replica.request('/api/probe-ready')).status === 204 } catch { return false }
  }, `Next replica ${name}`, 10_000)
  return { port, replica }
}

test('standalone Next reuses hybrid route bytes and bounds requests during an S3-only outage', { timeout: 120_000 }, async (t) => {
  const work = await mkdtemp(join(tmpdir(), 'next-infra-c13-http-'))
  t.after(() => rm(work, { recursive: true, force: true }))
  const origin = await fixtureOrigin()
  t.after(origin.stop)
  const objectServer = await garage(t, work, 'runtime-s3')
  const cache = await objectServer('runtime')
  const database = await backend(t, 'valkey')
  const relay = await objectRelay(t, cache.env.LOCAL_PROOF_S3_URL)
  const env = {
    PATH: process.env.PATH, CI: '1', NEXT_TELEMETRY_DISABLED: '1', PROBE_ORIGIN: origin.url,
    PROBE_CANDIDATE: 'local-proof', PROBE_LOCAL_PROOF: '1', REDIS_URL: database.url,
  }
  await build({ origin, env })
  origin.ready()
  const shared = { ...env, ...cache.env, LOCAL_PROOF_S3_URL: relay.url, LOCAL_PROOF_NAMESPACE: 'catalog-http' }
  const a = await start(t, work, 'a', shared)
  const b = await start(t, work, 'b', shared)
  const inline = await start(t, work, 'inline', { ...env, LOCAL_PROOF_NAMESPACE: 'catalog-http-inline' })
  const gateway = httpReplica('gateway', await proofGateway(t, work, { a: a.port, b: b.port, native: inline.port }))
  const route = (slug) => `/api/tagged-route-cache/${slug}`
  const ask = (slug, destination) => gateway.request(route(slug), { headers: { 'X-Proof-Replica': destination } })
  await until(async () => {
    try { return (await gateway.request('/api/probe-ready')).status === 204 } catch { return false }
  }, 'the HAProxy gateway', 10_000)

  const baseline = await inline.replica.request(route('hybrid-control'))
  assert.equal(baseline.revision, 100)
  assert.equal(baseline.json.payload.length, 96 * 1024)
  assert.equal(relay.calls(), 0)

  const inlineWarm = await ask('small', 'a')
  const warm = await ask('hybrid-product', 'a')
  assert.equal(warm.revision, 100)
  await until(async () => (await cache.client.send(new s3.ListObjectsV2Command({
    Bucket: cache.bucket, Prefix: 'cache/v1/catalog-http/APP_ROUTE/',
  }))).Contents?.length === 1, 'a large runtime route write')
  const reused = await until(async () => {
    const response = await ask('hybrid-product', 'b')
    return response.marker === warm.marker && response
  }, 'a peer replay of the published route')
  assert.equal(reused.sha256, warm.sha256)
  assert.equal(origin.calls('tagged-route', 'hybrid-product'), 1)

  relay.disconnect()
  try {
    assert.equal((await ask('small', 'b')).marker, inlineWarm.marker)
    const cut = await ask('hybrid-product', 'b')
    assert.equal(cut.revision, 100)
    assert.notEqual(cut.marker, warm.marker)

    origin.edit('hybrid-product')
    const invalidation = await gateway.request('/api/invalidate?operation=expire&slug=hybrid-product', {
      method: 'POST', headers: { 'X-Proof-Replica': 'b' },
    })
    assert.equal(invalidation.json.dispatched, true)
    await until(async () => (await database.client.keys('catalog-http:receipt:*')).length === 1,
      'a shared invalidation receipt while S3 is unavailable')

    const prefixes = Array.from({ length: 4 }, (_, index) => `hybrid-budget-${index}`)
    const releases = prefixes.map((slug) => origin.pause(slug))
    const simultaneous = prefixes.map((slug) => ask(slug, 'a'))
    try {
      await until(() => prefixes.every((slug) => origin.calls('tagged-route', slug) === 1), 'four admitted route regenerations')
      const excess = await ask('hybrid-over-budget', 'a')
      assert.equal(excess.status, 503)
      assert.equal(origin.calls('tagged-route', 'hybrid-over-budget'), 0)
    } finally { releases.forEach((release) => release()); await Promise.all(simultaneous) }
    t.diagnostic('HAProxy admitted four held regenerations. Excess returned 503 without reaching origin.')
  } finally { relay.restore() }

  const recovered = await ask('hybrid-product', 'a')
  assert.equal(recovered.revision, 80)
  assert.notEqual(recovered.sha256, warm.sha256)
  const peer = await until(async () => {
    const response = await ask('hybrid-product', 'b')
    return response.marker === recovered.marker && response
  }, 'peer reuse after object storage recovers')
  assert.equal(peer.sha256, recovered.sha256)
})
