import { until } from './lab.mjs'

const post = { method: 'POST' }
async function expire(replica, slug, operation = 'expire') {
  const start = replica.events.length
  const response = await replica.request(`/api/invalidate?slug=${slug}&operation=${operation}`, post)
  if (replica.mutationMethod) {
    const trace = () => replica.events.slice(start).filter(({ method }) => method === replica.mutationMethod)
    try {
      await until(() => trace().some(({ event }) => event === 'return' || event === 'throw'), 'invalidation handler outcome', 1000)
    } catch (error) {
      if (!error.message.startsWith('Timed out waiting')) throw error
      response.handlerOutcome = 'unobserved'
    }
    response.handlerTrace = trace()
  }
  return response
}
const fetchPath = (slug) => `/fetch-probe/${slug}`

const readinessPath = fetchPath('shared-readiness')

async function waitForWrite(replica, start, kind) {
  if (!kind || !replica.mutationMethod) return
  await until(() => replica.events.slice(start).some((entry) =>
    entry.event === 'return' && entry.method === 'set' &&
      (kind === 'stream' ? entry.family === 'plural' : entry.value?.kind === kind)),
  `${replica.replica} ${kind} publication`)
}

async function confirmConnection(replica) {
  await until(async () => {
    const start = replica.events.length
    await replica.request(readinessPath)
    return replica.events.slice(start).some(({ event, method, result }) =>
      event === 'return' && method === 'get' && result?.kind === 'FETCH')
  }, `${replica.replica} shared cache hit on readiness key`)
}

async function warm(a, b, path, kind) {
  const start = a.events.length
  const first = await a.request(path)
  await waitForWrite(a, start, kind)
  const sameReplica = await a.request(path)
  const secondReplica = await b.request(path)
  if (!path.includes('runtime')) return { first, sameReplica, secondReplica }

  const reversePath = path.replace('runtime', 'runtime-reverse')
  const reverseStart = b.events.length
  const reverseFirst = await b.request(reversePath)
  await waitForWrite(b, reverseStart, kind)
  const reverseSecond = await a.request(reversePath)
  return { first, sameReplica, secondReplica, reverseFirst, reverseSecond }
}

async function pages(a, b) {
  return {
    ...await warm(a, b, '/pages-isr/runtime-pages', a.mutationMethod === 'revalidateTag' ? 'PAGES' : undefined),
    json: await b.request('/_next/data/release-a/pages-isr/runtime-pages.json'),
  }
}

export async function compare(context) {
  const { a, b, candidate, suite, backend } = context
  if (suite === 'pages') return { pages: await pages(a, b) }
  if (suite === 'plural') return plural(context)
  if (suite === 'images') return { images: await image(context) }

  if (backend) {
    await confirmConnection(a)
    await confirmConnection(b)
  }
  const result = {
    pages: await pages(a, b),
    app: await warm(a, b, '/app-isr/runtime-app', 'APP_PAGE'),
    route: await warm(a, b, '/api/route-cache/runtime-route', 'APP_ROUTE'),
    fetch: await warm(a, b, fetchPath('runtime-fetch'), 'FETCH'),
    noStore: await warm(a, b, fetchPath('no-store-runtime')),
    seed: await seed(context),
    invalidation: await invalidation(context),
    action: await action(context),
    lateWriter: await lateWriter(context, false),
    failedWriter: await lateWriter(context, true),
    outage: await outage(context, false),
    partialOutage: await outage(context, true),
    delayedPrimary: await delayedPrimary(context),
    missedNotifications: await missedNotifications(context),
    indexLoss: await indexLoss(context),
    errors: candidate === 'experimental' ? await errors(context) : undefined,
    images: await image(context),
  }
  if (candidate === 'official') result.indexInterleaving = await indexInterleaving(context)
  return result
}

async function image({ a, b, origin }) {
  const url = '/_next/image?url=%2Fapi%2Fimage-source&w=64&q=75'
  const options = { headers: { Accept: 'image/webp' } }
  const before = origin.calls('image', 'image')
  const first = await a.request(url, options)
  const repeated = await a.request(url, { headers: { ...options.headers, 'If-None-Match': first.etag } })
  const fromB = await b.request(url, options)
  return { first, repeated, fromB, sourceCalls: origin.calls('image', 'image') - before }
}

async function seed({ a, b, replica, origin, candidate }) {
  const path = '/pages-isr/seed'
  const first = await a.request(path)
  origin.edit('seed')
  const updated = await b.request('/api/revalidate?slug=seed', post)
  const current = await b.request(path)
  const fromA = await a.request(path)
  const c = await replica('C')
  if (c.relay) await confirmConnection(c)
  const cleanC = await c.request(path)
  if (candidate !== 'forte') return { first, updated, current, fromA, cleanC }

  const overwrite = await replica('C-seed-overwrite', { env: { PROBE_SEED: 'overwrite' } })
  const afterOverwrite = await a.request(path)
  const overwriteView = await overwrite.request(path)
  await b.request('/api/revalidate?slug=seed', post)
  const currentAgain = await b.request(path)
  const preserve = await replica('C-seed-preserve', { env: { PROBE_SEED: 'preserve' } })
  const afterPreserve = await a.request(path)
  return { first, updated, current, fromA, cleanC, afterOverwrite, overwriteView, currentAgain,
    afterPreserve, preserveView: await preserve.request(path) }
}

async function invalidation({ a, b, origin }) {
  const results = {}
  for (const [operation, route] of [['path', '/app-isr/'], ['max', '/fetch-probe/'], ['expire', '/fetch-probe/']]) {
    const slug = `invalidate-${operation}`
    const path = route + slug
    const first = await warm(a, b, path, operation === 'path' ? 'APP_PAGE' : 'FETCH')
    origin.edit(slug)
    const dispatched = await expire(b, slug, operation)
    const eligible = await a.request(path)
    let converged
    try {
      converged = await until(async () => {
        const observed = await a.request(path)
        return observed.revision === 80 && observed
      }, `${operation} convergence`, 900)
    } catch (error) {
      if (!error.message.startsWith('Timed out waiting')) throw error
    }
    results[operation] = { first, dispatched, eligible, converged, originCalls: origin.calls(route.includes('app-isr') ? 'app' : 'fetch', slug) }
  }
  return results
}

async function action({ a, b, origin }) {
  const slug = 'action-update'
  const first = await warm(a, b, fetchPath(slug), 'FETCH')
  origin.edit(slug)
  const submitted = await submitAction(b, slug)
  return { first, submitted, eligible: await a.request(fetchPath(slug)) }
}

async function submitAction(replica, slug) {
  const path = `/action-probe/${slug}`
  const html = await replica.request(path, { capture: true })
  const form = html.body.match(/<form[^>]*>(.*?)<button/s)?.[1] ?? ''
  const body = new FormData()
  for (const [input] of form.matchAll(/<input[^>]*>/g)) {
    const name = /name="([^"]*)"/.exec(input)?.[1]
    const value = /value="([^"]*)"/.exec(input)?.[1] ?? ''
    if (name) body.append(name, value.replaceAll('&quot;', '"').replaceAll('&amp;', '&'))
  }
  if (![...body.keys()].some((key) => /^\$ACTION_(REF|ID)_/.test(key))) {
    throw new Error('Server Action form did not include a React action field')
  }
  const start = replica.events.length
  const response = await replica.request(path, { method: 'POST', body, sameOrigin: true })
  return { response, actionRead: replica.events.slice(start).find(({ event }) => event === 'action-read') }
}

async function lateWriter({ a, b, origin, replica }, error) {
  const slug = error ? 'late-error' : 'late-success'
  const path = fetchPath(slug)
  const resume = origin.pause(slug)
  const writerStart = a.events.length
  const delayed = a.request(path)
  // Observe the origin read before editing and dispatching invalidation.
  try {
    await until(() => origin.calls('fetch', slug) === 1, 'paused render on A')
    origin.edit(slug)
    const dispatched = await expire(b, slug)
    const currentStart = b.events.length
    const fromB = await b.request(path)
    await waitForWrite(b, currentStart, 'FETCH')
    resume(error)
    const fromA = await delayed
    if (!error) await waitForWrite(a, writerStart, 'FETCH')
    const c = await replica(error ? 'C-late-error' : 'C-late-success')
    if (c.relay) await confirmConnection(c)
    return { dispatched, fromB, fromA, freshLookup: await c.request(path) }
  } finally { resume(error); await delayed.catch(() => {}) }
}

async function outage({ a, b, origin, backend }, partial) {
  const slug = partial ? 'outage-partial' : 'outage-all'
  const path = fetchPath(slug)
  const first = await warm(a, b, path, 'FETCH')
  b.relay?.disconnect()
  if (!partial) a.relay?.disconnect()
  let dispatched, concurrent, outageOriginCalls
  try {
    origin.edit(slug)
    dispatched = await expire(b, slug)
    const before = origin.calls('fetch', slug)
    concurrent = await Promise.all([a, b, a, b].map((replica) => replica.request(path)))
    outageOriginCalls = origin.calls('fetch', slug) - before
  } finally {
    a.relay?.restore()
    b.relay?.restore()
  }
  // Prove both connections via an unrelated hit before reading the old price.
  if (backend) await Promise.all([confirmConnection(a), confirmConnection(b)])
  const recovered = await a.request(path)
  const committed = await expire(b, slug)
  const regenerationStart = a.events.length
  const regenerated = await a.request(path)
  await waitForWrite(a, regenerationStart, 'FETCH')
  const reused = await b.request(path)
  return { first, dispatched, concurrent, outageOriginCalls, recovered, committed, regenerated, reused }
}

async function delayedPrimary({ a, b, origin }) {
  if (!a.relay) return { status: 'unsupported', reason: 'Local cache has no Valkey connection' }
  const slug = 'outage-delayed'
  const path = fetchPath(slug)
  const first = await warm(a, b, path, 'FETCH')
  origin.edit(slug)
  const hold = b.relay.pause(({ name }) => name === 'GET')
  const started = performance.now()
  const pending = b.request(path).catch((error) => ({ error: error.name, ms: Math.round(performance.now() - started) }))
  try {
    await hold.reached()
    const whileDelayed = await pending
    hold.release()
    const committed = await expire(b, slug)
    return { first, whileDelayed, committed, recovered: await a.request(path) }
  } finally { hold.release(); await pending }
}

async function missedNotifications({ a, b, origin }) {
  if (!b.relay) return { status: 'unsupported', reason: 'Local cache has no Valkey connection' }
  const slug = 'missed-tags'
  const path = fetchPath(slug)
  const unrelated = fetchPath('unrelated-tags')
  const first = await warm(a, b, path, 'FETCH')
  const untouched = await warm(a, b, unrelated, 'FETCH')
  b.relay.disconnect()
  origin.edit(slug)
  let immediate, max
  try {
    immediate = await expire(a, slug)
    max = await expire(a, slug, 'catalog-max')
  } finally { b.relay.restore() }
  await confirmConnection(b)
  return { first, untouched, immediate, max, eligible: await b.request(path), other: await b.request(unrelated) }
}

async function indexLoss({ a, b, origin, backend, candidate }) {
  if (!backend) return { status: 'unsupported', reason: 'Local cache has no Valkey index' }
  const slug = 'lost-tag-index'
  const path = fetchPath(slug)
  const client = backend.client
  const previous = candidate === 'forte' ? new Set(await client.hKeys('forte:tags')) : undefined
  const { first, secondReplica: reused } = await warm(a, b, path, 'FETCH')
  let removed
  if (candidate === 'forte') {
    const fields = (await client.hKeys('forte:tags')).filter((field) => !previous.has(field))
    if (fields.length !== 1) throw new Error('Expected exactly one newly indexed ForteDigital entry')
    removed = await client.hDel('forte:tags', fields[0])
  } else {
    const prefix = candidate === 'official' ? 'nextjs:tag:' : 'probe:tag:'
    removed = await client.del(prefix + 'price:' + slug)
  }
  origin.edit(slug)
  const dispatched = await expire(a, slug)
  return { first, reused, removed, dispatched, eligible: await b.request(path), secondLookup: await a.request(path) }
}

async function indexInterleaving({ a, b, origin, backend }) {
  const slug = 'index-gap'
  const hold = a.relay.pause(({ name, key }) => name === 'SADD' && key === `nextjs:tag:price:${slug}`)
  const previous = new Set(await backend.client.keys('nextjs:cache:*'))
  const pending = a.request(fetchPath(slug))
  try {
    await hold.reached()
    const valuePublished = (await backend.client.keys('nextjs:cache:*')).some((key) => !previous.has(key))
    const priceIndexed = await backend.client.exists(`nextjs:tag:price:${slug}`) === 1
    origin.edit(slug)
    const invalidated = await expire(b, slug)
    hold.release()
    const first = await pending
    return { valuePublished, priceIndexed, invalidated, first, after: await b.request(fetchPath(slug)) }
  } finally { hold.release(); await pending.catch(() => {}) }
}

async function errors({ replica }) {
  const result = {}
  for (const method of ['get', 'set', 'revalidateTag']) {
    const server = await replica(`error-${method}`, { env: { PROBE_THROW: method } })
    result[method] = method === 'revalidateTag'
      ? await expire(server, 'error')
      : await server.request(fetchPath(`error-${method}`))
  }
  return result
}

async function plural({ a, b, origin, backend }) {
  const result = { hybridPages: await pages(a, b) }
  const rejectedSlug = 'rejected-stream'
  const rejectedPath = `/stream-probe?kind=remote&slug=${rejectedSlug}`
  const resume = origin.pause(rejectedSlug)
  const pending = a.request(rejectedPath).catch((error) => ({ error: error.name }))
  try {
    await until(() => origin.calls('remote', rejectedSlug) === 1, 'cached stream origin read')
    resume(true)
    result.renderRejection = { failed: await pending, retry: await b.request(rejectedPath) }
  } finally { resume(true); await pending }
  for (const kind of ['default', 'remote']) {
    const slug = `runtime-${kind}`
    const path = `/stream-probe?kind=${kind}&slug=${slug}`
    const replay = await warm(a, b, path, 'stream')
    origin.edit(slug)
    const dispatched = await expire(b, slug)
    const after = await a.request(path)
    const softPath = await expire(b, slug, 'soft-path')
    const afterSoftPath = await a.request(path)
    let metadataLoss
    if (backend) {
      const lossSlug = `history-${kind}`
      const lossPath = `/stream-probe?kind=${kind}&slug=${lossSlug}`
      const first = await warm(a, b, lossPath, 'stream')
      origin.edit(lossSlug)
      const committed = await expire(b, lossSlug)
      const removed = await backend.client.del(`nextjs:use-cache-tag:price:${lossSlug}`)
      metadataLoss = { first, committed, removed, eligible: await a.request(lossPath) }
    }
    result[kind] = { replay, dispatched, after, softPath, afterSoftPath, metadataLoss }
  }
  if (backend) {
    b.relay.disconnect()
    try {
      result.updateTagsOffline = await expire(b, 'runtime-remote')
    } finally { b.relay.restore() }
  }
  return result
}

export async function releases({ a, b, origin }) {
  const result = {}
  for (const server of [a, b]) {
    const release = server === a ? 'release-a' : 'release-b'
    const html = await server.request('/pages-isr/seed', { capture: true })
    const asset = /src="(\/_next\/static\/[^"]+)"/.exec(html.body)?.[1]?.replaceAll('&amp;', '&')
    delete html.body
    const headers = { RSC: '1', 'x-deployment-id': release }
    const flight = await server.request('/app-isr/seed', { headers })
    const followFlight = flight.location && await server.request(flight.location, { headers, capture: true })
    if (followFlight) {
      followFlight.servedRelease = /release-[ab]\/app\/seed/.exec(followFlight.body)?.[0]
      delete followFlight.body
    }
    result[release] = {
      html,
      pagesData: await server.request(`/_next/data/${release}/pages-isr/seed.json`),
      foreignPagesData: await server.request(`/_next/data/${server === a ? 'release-b' : 'release-a'}/pages-isr/seed.json`),
      flight, followFlight, chunk: asset && await server.request(asset),
      action: await submitAction(server, 'two-build-action'),
    }
  }
  result.identicalRuntimeKey = {
    a: await a.request('/pages-isr/release-runtime'),
    b: await b.request('/pages-isr/release-runtime'),
  }
  const slug = 'retained-edit'
  const path = fetchPath(slug)
  const first = await warm(a, b, path, 'FETCH')
  origin.edit(slug)
  const invalidation = await expire(a, slug)
  result.retainedEdit = { first, invalidation, a: await a.request(path), b: await b.request(path) }
  return result
}
