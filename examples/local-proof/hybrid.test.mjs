import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { serialize } from 'node:v8'
import { gate, until } from '../framework-probes/probe/lab.mjs'
import { backend, garage, objectRelay, replica, s3 } from './hybrid-lab.mjs'

const boundaries = { PAGES: 128 << 10, APP_PAGE: 128 << 10, APP_ROUTE: 64 << 10, FETCH: 64 << 10, IMAGE: 256 << 10 }
const inlineLimit = 2 ** 21
const cacheLimit = 2 ** 23
const list = (role, options) => role.client.send(new s3.ListObjectsV2Command({ Bucket: role.bucket, ...options }))
const put = (role, Key, Body) => role.client.send(new s3.PutObjectCommand({ Bucket: role.bucket, Key, Body }))
const denied = (error) => error.$metadata?.httpStatusCode === 403

function sample(kind, length, byte = 73) {
  const text = String.fromCharCode(byte)
  switch (kind) {
    case 'PAGES': return { kind, html: text.repeat(length), pageData: { ok: true }, headers: { 'x-fixture': 'value' } }
    case 'APP_PAGE': return { kind, html: '<main>App</main>', rscData: Buffer.alloc(length, byte), postponed: 'fixture' }
    case 'APP_ROUTE': return { kind, body: Buffer.alloc(length, byte), status: 201, headers: { 'content-type': 'text/plain' } }
    case 'FETCH': return { kind, data: { body: text.repeat(length), headers: { 'x-fixture': 'value' }, url: 'https://example.test/fixture', status: 200 }, revalidate: 60 }
    case 'IMAGE': return { kind, buffer: Buffer.alloc(length, byte), etag: 'r13', extension: 'webp', revalidate: 60, upstreamEtag: 'upstream' }
  }
}

function exactValue(kind, target, cacheControl) {
  let length = target
  for (let attempt = 0; attempt < 4; attempt++) {
    const value = sample(kind, length)
    const size = serialize({ value, lastModified: Date.now(), cacheControl }).length
    if (target === size) return value
    length += target - size
  }
  throw new Error('Cannot create a fixture of the exact size')
}

async function entries(client, namespace, kind) {
  const keys = await client.keys(`${namespace}:entry:${kind}:*`)
  return Promise.all(keys.map(async (key) => [key, await client.hGet(key, 'body')]))
}

for (const kind of ['valkey', 'redis']) {
  test(`C13 ${kind}: hybrid cache placement, publication fencing, recovery and ownership`, { timeout: 120_000 }, async (t) => {
    const work = await mkdtemp(join(tmpdir(), 'next-infra-c13-'))
    t.after(() => rm(work, { recursive: true, force: true }))
    const primary = await garage(t, work, 'primary')
    const cache = await primary('runtime')
    const assets = await primary('assets')
    const manifests = await primary('manifests')
    const database = await backend(t, kind)
    assert.equal(database.version, kind === 'valkey' ? '9.2.2' : '8.6.3')

    const namespace = 'catalog-main'
    const main = { REDIS_URL: database.url, ...cache.env, LOCAL_PROOF_NAMESPACE: namespace }
    const relay = await objectRelay(t, cache.env.LOCAL_PROOF_S3_URL)
    const shared = { ...main, LOCAL_PROOF_S3_URL: relay.url }
    const a = await replica(t, shared)
    const b = await replica(t, shared)
    const inline = await replica(t, { REDIS_URL: database.url, LOCAL_PROOF_NAMESPACE: 'catalog-inline' })

    for (const [family, boundary] of Object.entries(boundaries)) {
      const context = { kind: family, cacheControl: { revalidate: 60, expire: 120 } }
      const samples = [boundary - 1, boundary, boundary + 1, cacheLimit - 1, cacheLimit, cacheLimit + 1]
      for (const size of samples) {
        const value = exactValue(family, size, context.cacheControl)
        const key = `boundary-${size}`
        const started = performance.now()
        await a('set', key, value, context)
        const written = performance.now()
        const result = await b('get', key, context)
        if (family === 'IMAGE') t.diagnostic(`IMAGE ${size} bytes, write ${(written - started).toFixed(1)} ms, read ${(performance.now() - written).toFixed(1)} ms`)
        if (size > cacheLimit) assert.equal(result, null)
        else {
          assert.deepEqual(result.value, value)
          assert.deepEqual(result.cacheControl, context.cacheControl)
        }
      }
      const bodies = (await entries(database.client, namespace, family)).map(([, body]) => body)
      assert.equal(bodies.filter((body) => body?.startsWith('1:')).length, 2)
      assert.equal(bodies.filter((body) => body?.startsWith('2:') && body.length < 128).length, 3)
      const before = relay.calls()
      for (const size of [inlineLimit - 1, inlineLimit, inlineLimit + 1]) {
        const value = exactValue(family, size, context.cacheControl)
        await inline('set', `inline-${size}`, value, context)
        const result = await inline('get', `inline-${size}`, context)
        if (size > inlineLimit) assert.equal(result, null)
        else assert.deepEqual(result.value, value)
      }
      assert.equal(relay.calls(), before)
    }

    const small = sample('APP_ROUTE', 128)
    const stale = sample('APP_ROUTE', 512 << 10, 97)
    const fresh = sample('APP_ROUTE', 512 << 10, 98)
    const context = { kind: 'APP_ROUTE', tags: ['catalog'] }
    const noTags = { kind: 'APP_ROUTE' }
    await a('set', 'inline', small, noTags)
    await a('set', 'recovery', stale, context)
    relay.disconnect()
    try {
      assert.deepEqual((await b('get', 'inline', noTags)).value, small)
      assert.equal(await b('get', 'recovery', context), null)
      await b('revalidateTag', 'catalog')
      await b('set', 'unavailable', fresh, context)
      assert.equal(await a('get', 'unavailable', context), null)
    } finally { relay.restore() }
    assert.equal(await b('get', 'recovery', context), null)
    await b('set', 'recovery', fresh, context)
    assert.deepEqual((await a('get', 'recovery', context)).value, fresh)
    assert.ok((await entries(database.client, namespace, 'APP_ROUTE')).every(([, body]) =>
      body?.startsWith('2:') || body.length < 128_000))

    const cut = relay.hold('PUT')
    const interrupted = a('set', 'interrupted', stale, context)
    await cut.reached()
    cut.resume(true)
    await interrupted
    assert.equal(await b('get', 'interrupted', context), null)

    const delayed = relay.hold('GET')
    const publication = a('set', 'late', stale, context)
    await delayed.reached()
    const during = (await list(cache)).Contents.length
    await b('revalidateTag', 'catalog')
    delayed.resume()
    await publication
    assert.equal((await list(cache)).Contents.length, during)
    assert.equal(await b('get', 'late', context), null)

    const concurrent = relay.hold('PUT')
    const first = a('set', 'race', stale, context)
    await concurrent.reached()
    await b('set', 'race', fresh, context)
    concurrent.resume()
    await first
    assert.deepEqual((await a('get', 'race', context)).value, fresh)

    const download = relay.hold('GET')
    const reading = a('get', 'race', context)
    await download.reached()
    await b('revalidateTag', 'catalog')
    download.resume()
    assert.equal(await reading, null)

    const metadataRelay = await gate(Number(new URL(database.url).port))
    t.after(metadataRelay.stop)
    const reconnectScope = 'catalog-reconnect'
    const reconnect = await replica(t, { ...shared, REDIS_URL: metadataRelay.url, LOCAL_PROOF_NAMESPACE: reconnectScope })
    await reconnect('set', 'reconnect', fresh, noTags)
    const clientIds = async () => (await database.client.sendCommand(['CLIENT', 'LIST'])).match(/\bid=\d+/g)
    const connected = await clientIds()
    const crossing = relay.hold('GET')
    const spanningRead = reconnect('get', 'reconnect', noTags)
    try {
      await crossing.reached()
      metadataRelay.disconnect()
      metadataRelay.restore()
      await until(async () => (await clientIds()).some((id) => !connected.includes(id)), 'metadata client reconnect', 600)
    } finally { crossing.resume() }
    assert.equal(await spanningRead, null)
    assert.equal(await database.client.get(`${reconnectScope}:epoch`), '1')

    const previewRole = await primary('runtime-preview')
    const billingRole = await primary('runtime-billing')
    const preview = await replica(t, { ...main, ...previewRole.env, LOCAL_PROOF_NAMESPACE: 'catalog-preview' })
    const otherApp = await replica(t, { ...main, ...billingRole.env, LOCAL_PROOF_NAMESPACE: 'billing-main' })
    const retained = await replica(t, { ...main, PROBE_RELEASE: 'release-retained' })
    for (const worker of [preview, otherApp, retained]) await worker('set', 'isolation', stale, context)
    await a('set', 'isolation', fresh, context)
    assert.deepEqual((await retained('get', 'isolation', context)).value, stale)
    await a('revalidateTag', 'catalog')
    for (const worker of [a, retained]) assert.equal(await worker('get', 'isolation', context), null)
    for (const worker of [preview, otherApp]) assert.deepEqual((await worker('get', 'isolation', context)).value, stale)

    for (const role of [previewRole, billingRole]) {
      const [object] = (await list(role)).Contents
      await assert.rejects(cache.client.send(new s3.GetObjectCommand({ Bucket: role.bucket, Key: object.Key })), denied)
      await assert.rejects(cache.client.send(new s3.PutObjectCommand({ Bucket: role.bucket, Key: object.Key, Body: 'deny' })), denied)
      await assert.rejects(list({ ...role, bucket: cache.bucket }), denied)
    }
    for (const role of [assets, manifests]) {
      await put(role, 'fixture', 'keep')
      const head = await role.client.send(new s3.HeadObjectCommand({ Bucket: role.bucket, Key: 'fixture' }))
      assert.equal(head.ContentLength, 4)
      await assert.rejects(cache.client.send(new s3.DeleteObjectCommand({ Bucket: role.bucket, Key: 'fixture' })), denied)
      await assert.rejects(role.client.send(new s3.PutObjectCommand({ Bucket: cache.bucket, Key: 'denied', Body: 'deny' })), denied)
    }
    const page = await list(cache, { MaxKeys: 1 })
    assert.equal(page.IsTruncated, true)
    assert.equal((await list(cache, { MaxKeys: 1, ContinuationToken: page.NextContinuationToken })).Contents.length, 1)
    assert.equal((await fetch(new URL('/runtime', cache.env.LOCAL_PROOF_S3_URL))).ok, false)

    await a('set', 'live', fresh, noTags)
    const [existing] = (await list(cache)).Contents
    const otherSchema = existing.Key.replace('cache/v1/', 'cache/v2/')
    await put(cache, otherSchema, 'keep other schema')
    assert.equal(await a('collectObjects'), 0)
    await until(async () => (await database.client.keys(`${namespace}:upload:*`)).length === 0, 'abandoned upload leases', 7000)
    assert.equal(await a('collectObjects', 0), 3)
    const liveRead = relay.hold('GET')
    const live = a('get', 'live', noTags)
    await liveRead.reached()
    assert.equal(await b('collectObjects', 0), 0)
    liveRead.resume()
    assert.deepEqual((await live).value, fresh)
    assert.equal((await list(cache, { Prefix: otherSchema })).Contents.length, 1)
    for (const role of [assets, manifests]) {
      const fixture = await role.client.send(new s3.GetObjectCommand({ Bucket: role.bucket, Key: 'fixture' }))
      assert.equal(await fixture.Body.transformToString(), 'keep')
    }
    for (const worker of [preview, otherApp]) assert.deepEqual((await worker('get', 'isolation', context)).value, stale)

    const second = await garage(t, work, 'separate')
    const runtime = await second('isolated-runtime')
    const imageScope = 'catalog-image'
    const image = await replica(t, { ...main, ...runtime.env, LOCAL_PROOF_NAMESPACE: imageScope })
    const value = sample('IMAGE', 512 << 10)
    const imageContext = { kind: 'IMAGE' }
    await image('set', 'photo', value, imageContext)
    assert.deepEqual((await image('get', 'photo', imageContext)).value, value)
    const [imageObject] = (await list(runtime)).Contents
    assert.equal((await list(cache, { Prefix: `cache/v1/${imageScope}/` })).Contents?.length ?? 0, 0)
    await put(runtime, imageObject.Key, Buffer.alloc(imageObject.Size, 91))
    assert.equal(await image('get', 'photo', imageContext), null)
    await runtime.client.send(new s3.DeleteObjectCommand({ Bucket: runtime.bucket, Key: imageObject.Key }))
    assert.equal(await image('get', 'photo', imageContext), null)
    for (const [worker, scope] of [[image, imageScope], [inline, 'catalog-inline']]) {
      await worker('set', 'photo', value, imageContext)
      const records = await entries(database.client, scope, 'IMAGE')
      await Promise.all(records.map(([key]) => database.client.expire(key, 0)))
      assert.equal(await worker('get', 'photo', imageContext), null)
    }
  })
}
