import assert from 'node:assert/strict'
import { until } from '../framework-probes/probe/lab.mjs'
import { published } from './workload.mjs'

const post = { method: 'POST' }
const fetchPath = (slug) => `/fetch-probe/${slug}`
const expire = (replica, slug, operation = 'expire') => replica.request(`/api/invalidate?slug=${slug}&operation=${operation}`, post)
const lateWriterFamilies = [
  { family: 'fetch', kind: 'FETCH', path: '/fetch-probe/' },
  { family: 'pages', kind: 'PAGES', path: '/pages-isr/' },
  { family: 'app', kind: 'APP_PAGE', path: '/app-isr/' },
  { family: 'tagged-route', kind: 'APP_ROUTE', path: '/api/tagged-route-cache/' },
]
const lateSlug = (family, error) => `late-${family}-${error ? 'error' : 'success'}`

async function warm(replica, backend, path, kind = 'FETCH') {
  const before = await backend.entries(kind)
  const response = await replica.request(path)
  assert.equal(response.status, 200)
  assert.equal(response.revision, 100)
  return { response, key: await published(backend, kind, before) }
}

export async function committed(backend, previous, tag) {
  const operation = await until(async () => {
    const history = await backend.tag(tag)
    const generation = history?.events.at(-1)?.[0]
    return (await backend.receipts()).find((receipt) =>
      receipt.generation === generation && !previous.has(receipt.operation))
  }, `independent Valkey receipt for ${tag}`)
  return { ...operation, tag, observedAt: Date.now() }
}

export async function receiptIds(backend) {
  return new Set((await backend.receipts()).map(({ operation }) => operation))
}

async function afterReconnect(replica, backend, previousEpoch, slug) {
  await until(async () => {
    await replica.request(fetchPath(`reconnect-${slug}`))
    return await backend.epoch() > previousEpoch
  }, `replica ${replica.replica} to reconnect and establish a Valkey fence`)
}

export async function checkInvalidation({ a, b, origin, backend }) {
  const untouched = await warm(a, backend, fetchPath('untouched'))
  const observations = {}
  for (const [operation, slug, path, kind, tag] of [
    ['expire', 'immediate', fetchPath('immediate'), 'FETCH', 'price:immediate'],
    ['max', 'profile-max', fetchPath('profile-max'), 'FETCH', 'price:profile-max'],
    ['path', 'app-path', '/app-isr/app-path', 'APP_PAGE', '_N_T_/app-isr/app-path'],
  ]) {
    const first = await warm(a, backend, path, kind)
    const previous = await receiptIds(backend)
    await origin.edit(slug)
    const completed = await expire(b, slug, operation)
    const commit = await committed(backend, previous, tag)
    const eligible = await a.request(path)
    const converged = operation === 'max' ? await until(async () => {
      const response = await a.request(path)
      return response.revision === 80 && response
    }, 'max profile to converge within 2 seconds', 2000) : eligible
    assert.equal(completed.status, 200)
    assert.equal(converged.status, 200)
    assert.equal(converged.revision, 80)
    if (operation === 'max') assert.ok([100, 80].includes(eligible.revision))
    observations[operation] = { first: first.response, completed, commit, eligible, converged }
  }
  const other = await b.request(fetchPath('untouched'))
  assert.equal(other.count, untouched.response.count)
  assert.equal(await origin.calls('fetch', 'untouched'), 1)

  const actionSlug = 'same-action-read'
  await warm(a, backend, fetchPath(actionSlug))
  const previous = await receiptIds(backend)
  await origin.edit(actionSlug)
  const actionPath = `/action-probe/${actionSlug}`
  const html = await b.request(actionPath, { capture: true })
  const form = html.body.match(/<form[^>]*>(.*?)<button/s)?.[1] ?? ''
  const body = new FormData()
  for (const [input] of form.matchAll(/<input[^>]*>/g)) {
    const name = /name="([^"]*)"/.exec(input)?.[1]
    const value = /value="([^"]*)"/.exec(input)?.[1] ?? ''
    if (name) body.append(name, value.replaceAll('&quot;', '"').replaceAll('&amp;', '&'))
  }
  assert.ok([...body.keys()].some((key) => /^\$ACTION_(REF|ID)_/.test(key)))
  const completed = await b.request(actionPath, { ...post, body, sameOrigin: true })
  const commit = await committed(backend, previous, `price:${actionSlug}`)
  const eligible = await a.request(fetchPath(actionSlug))
  assert.equal(completed.status, 200)
  assert.equal(eligible.revision, 80)
  observations.action = { completed, commit, eligible }
  return observations
}

export async function recordColdSeed({ a, origin, backend }) {
  const path = '/pages-isr/seed'
  assert.deepEqual(await backend.entries(), [], 'clean Valkey starts with no entries')
  const { response, key } = await warm(a, backend, path, 'PAGES')
  const originCalls = await origin.calls('pages', 'seed')
  const entry = await backend.entry(key)
  assert.equal(entry.data.pageData.pageProps.revision, 100)
  assert.equal(originCalls, 1)
  return { response, key, originCalls, revision: entry.data.pageData.pageProps.revision }
}

export async function prepareSeed({ a, b, origin, backend, key }) {
  const path = '/pages-isr/seed'
  const warmBeforeRegeneration = await a.request(path)
  assert.equal(warmBeforeRegeneration.revision, 100)
  await origin.edit('seed')
  const completed = await b.request('/api/revalidate?slug=seed', post)
  const entry = await until(async () => {
    const current = await backend.entry(key)
    return current?.data.pageData?.pageProps?.revision === 80 && current
  }, 'regenerated Pages value in authoritative Valkey')
  const fromPeer = await a.request('/rewritten-pages/seed')
  const data = await a.request('/_next/data/release-a/pages-isr/seed.json')
  assert.equal(fromPeer.revision, 80)
  assert.equal(data.revision, 80)
  assert.equal(fromPeer.marker, data.marker)
  return { warmBeforeRegeneration, completed,
    commit: { revision: entry.data.pageData.pageProps.revision, lastModified: entry.lastModified }, fromPeer, data }
}

export async function checkOutages({ a, b, origin, backend, gates, gateway }) {
  const isolated = 'isolated-reader'
  const isolatedPath = fetchPath(isolated)
  await warm(a, backend, isolatedPath)
  await b.request(isolatedPath)
  const isolatedEpoch = await backend.epoch()
  await gates.b.disconnect()
  let afterImmediate, afterMax
  try {
    await origin.edit(isolated)
    const immediatePrevious = await receiptIds(backend)
    const immediateHTTP = await expire(a, isolated)
    afterImmediate = { http: immediateHTTP, commit: await committed(backend, immediatePrevious, `price:${isolated}`) }
    const maxPrevious = await receiptIds(backend)
    const maxHTTP = await expire(a, isolated, 'catalog-max')
    afterMax = { http: maxHTTP, commit: await committed(backend, maxPrevious, `catalog:${isolated}`) }
  } finally { await gates.b.restore() }
  await afterReconnect(b, backend, isolatedEpoch, isolated)
  const isolatedEligible = await b.request(isolatedPath)
  assert.equal(isolatedEligible.revision, 80)

  const slug = 'all-redis-relays-down'
  const path = fetchPath(slug)
  const { key } = await warm(a, backend, path)
  await b.request(path)
  const priorEpoch = await backend.epoch()
  const previous = await receiptIds(backend)
  await Promise.all([gates.a.disconnect(), gates.b.disconnect()])
  let refused, outageRequests, outageOriginCalls, bytesPreserved, receiptsUnchanged
  try {
    await origin.edit(slug)
    refused = await expire(b, slug)
    receiptsUnchanged = (await receiptIds(backend)).size === previous.size
    assert.ok(receiptsUnchanged)
    const before = await origin.calls('fetch', slug)
    outageRequests = await Promise.all(['a', 'b', 'a', 'b'].map((replica) => gateway.request(path, {
      headers: { 'X-Proof-Replica': replica },
    })))
    outageOriginCalls = await origin.calls('fetch', slug) - before
    assert.ok(outageOriginCalls <= 4)
    for (const observation of outageRequests) assert.equal(observation.revision, 80)
    bytesPreserved = (await backend.entry(key)).data.data.body !== undefined
    assert.ok(bytesPreserved)
  } finally { await Promise.all([gates.a.restore(), gates.b.restore()]) }
  await until(async () => {
    await Promise.all([a.request(fetchPath('reconnect-a')), b.request(fetchPath('reconnect-b'))])
    return await backend.epoch() >= priorEpoch + 2
  }, 'both disconnected replicas to establish Valkey fences')
  const recovered = await a.request(path)
  assert.equal(recovered.revision, 80)
  await until(async () => (await backend.entry(key))?.epoch === await backend.epoch(), 'refreshed entry after reconnect')
  const reused = await b.request(path)
  assert.equal(reused.revision, 80)
  assert.equal(reused.count, recovered.count)

  const partialSlug = 'invalidating-replica-isolated'
  const partialPath = fetchPath(partialSlug)
  await warm(a, backend, partialPath)
  await b.request(partialPath)
  const partialEpoch = await backend.epoch()
  await gates.b.disconnect()
  let partialHTTP, stillStale
  try {
    await origin.edit(partialSlug)
    partialHTTP = await expire(b, partialSlug)
    stillStale = await a.request(partialPath)
    assert.equal(stillStale.revision, 100)
  } finally { await gates.b.restore() }
  await afterReconnect(b, backend, partialEpoch, partialSlug)
  const partialPrevious = await receiptIds(backend)
  const status = await expire(a, partialSlug)
  const partialCommit = await committed(backend, partialPrevious, `price:${partialSlug}`)
  const partialRecovered = await a.request(partialPath)
  assert.equal(partialRecovered.revision, 80)
  return {
    isolated: { afterImmediate, afterMax, eligible: isolatedEligible },
    all: { refused, outageRequests, outageOriginCalls, bytesPreserved, receiptsUnchanged, recovered, reused },
    mutationCut: { status: 'unsupported', partialHTTP, stillStale, healthyHTTP: status, partialCommit, partialRecovered },
    configured: { commandTimeoutMs: 600, initialConnectWaitMs: 300, inFlightCommands: 16,
      commandRetries: 0, proxyConnectionsPerReplica: 4 },
  }
}

export async function checkInterruptedCommands({ a, b, origin, backend, gates }) {
  const lost = 'lost-invalidation-ack'
  const lostPath = fetchPath(lost)
  await warm(a, backend, lostPath)
  await b.request(lostPath)
  const epochBeforeLostReply = await backend.epoch()
  await origin.edit(lost)
  const previous = await receiptIds(backend)
  await gates.b.loseInvalidationReply()
  const completed = await expire(b, lost)
  const authoritative = await committed(backend, previous, `price:${lost}`)
  const eligible = await a.request(lostPath)
  assert.equal(eligible.revision, 80)
  await afterReconnect(b, backend, epochBeforeLostReply, lost)

  const interrupted = 'interrupted-publication'
  const interruptedPath = fetchPath(interrupted)
  const epochBeforeWrite = await backend.epoch()
  const previousKeys = await backend.entries('FETCH')
  await gates.b.pauseWrite()
  const pending = b.request(interruptedPath).catch((error) => ({ error: error.name }))
  let first
  try {
    await gates.b.commandReached()
    await gates.b.disconnect()
    await gates.b.resumeCommand()
    first = await pending
    const remaining = await backend.entries('FETCH')
    assert.deepEqual(remaining.sort(), previousKeys.sort())
    assert.equal(await backend.tag(`price:${interrupted}`), null)
  } finally {
    await gates.b.resumeCommand()
    await gates.b.restore()
    await pending
  }
  await afterReconnect(b, backend, epochBeforeWrite, interrupted)
  await origin.edit(interrupted)
  const after = await a.request(interruptedPath)
  assert.equal(after.status, 200)
  assert.equal(after.revision, 80)

  const delayed = 'delayed-cache-read'
  const delayedPath = fetchPath(delayed)
  await warm(a, backend, delayedPath)
  await origin.edit(delayed)
  await gates.b.pauseLookup()
  const pendingLookup = b.request(delayedPath)
  // Up to one bounded read and one bounded publication can occur before HTTP
  // completion. The outer deadline includes the origin read and scheduling.
  const responseCeilingMs = 1800
  let whileDelayed
  try {
    await gates.b.commandReached()
    whileDelayed = await pendingLookup
    assert.equal(whileDelayed.revision, 80)
    assert.ok(whileDelayed.ms <= responseCeilingMs, `bounded read took ${whileDelayed.ms}ms`)
  } finally {
    await gates.b.resumeCommand()
    await pendingLookup.catch(() => {})
  }
  return {
    lostAcknowledgment: { completed, authoritative, eligible },
    interruptedWrite: { first, noEntryOrTagCommitted: true, after },
    delayedRead: { whileDelayed, responseCeilingMs },
  }
}

export async function checkCorruption({ a, b, origin, backend }) {
  const observations = {}
  const tagLoss = 'missing-history'
  const first = await warm(a, backend, fetchPath(tagLoss))
  await origin.edit(tagLoss)
  assert.equal(await backend.removeTag(`price:${tagLoss}`), 1)
  assert.ok(await backend.entry(first.key))
  const after = await b.request(fetchPath(tagLoss))
  assert.equal(after.revision, 80)
  observations.missingTagHistory = { oldBytesPresent: true, after }
  for (const [type, body] of [
    ['truncated', '1:Bgg='], ['malformed', '1:ey?blob'], ['schema', '2:e30='], ['oversized', '1:' + 'a'.repeat(2_900_000)],
  ]) {
    const slug = `payload-${type}`
    const path = fetchPath(slug)
    const fixture = await warm(a, backend, path)
    await origin.edit(slug)
    await backend.client.hSet(fixture.key, 'body', body)
    const recovered = await b.request(path)
    assert.equal(recovered.status, 200)
    assert.equal(recovered.revision, 80)
    observations[type] = recovered
  }
  return observations
}

export async function runLateWriters({ a, b, origin, backend }) {
  const result = {}
  for (const { family, kind, path } of lateWriterFamilies) {
    for (const error of [false, true]) {
      const slug = lateSlug(family, error)
      const target = path + slug
      const gate = await origin.pause(slug)
      const pending = a.request(target).catch((failure) => ({ error: failure.name }))
      try {
        await until(async () => await origin.calls(family, slug) === 1, `A paused after reading revision 100 for ${slug}`)
        await origin.edit(slug)
        const previous = await receiptIds(backend)
        const priorKeys = await backend.entries(kind)
        const completed = kind === 'PAGES' ?
          await b.request(`/api/revalidate?slug=${slug}`, post) : await expire(b, slug)
        assert.equal(completed.status, 200)
        const fromB = await b.request(target)
        assert.equal(fromB.revision, 80)
        const stored = await backend.entry(await published(backend, kind, priorKeys))
        assert.equal(stored.kind, kind)
        const commit = kind === 'PAGES' ?
          { revision: stored.data.pageData.pageProps.revision, lastModified: stored.lastModified } :
          await committed(backend, previous, `price:${slug}`)
        if (kind === 'PAGES') assert.equal(commit.revision, 80)
        await gate(error)
        const fromA = await pending
        if (!error) assert.equal(fromA.revision, 100)
        result[slug] = { completed, commit, fromA, fromB }
      } finally {
        await gate(error).catch(() => undefined)
        await pending
      }
    }
  }
  return result
}

export async function checkJoin({ c, backend, origin }) {
  const startupSeed = await origin.calls('pages', 'seed')
  const seed = await c.request('/pages-isr/seed')
  const seedOriginCalls = await origin.calls('pages', 'seed') - startupSeed
  assert.equal(seed.revision, 80)
  assert.equal(seedOriginCalls, 0)
  const delayedWriters = {}
  for (const { family, path } of lateWriterFamilies) {
    const lateSuccess = await c.request(path + lateSlug(family, false))
    const lateError = await c.request(path + lateSlug(family, true))
    assert.equal(lateSuccess.status, 200)
    assert.ok([100, 80].includes(lateSuccess.revision))
    assert.equal(lateError.revision, 80)
    delayedWriters[family] = { lateError,
      lateSuccess: { status: lateSuccess.revision === 80 ? 'pass' : 'unsupported', observed: lateSuccess,
        reason: 'The singular handler has no public token linking the origin read to publication.' } }
  }
  return { seed, seedOriginCalls, delayedWriters, epoch: await backend.epoch() }
}
