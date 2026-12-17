const { createHash, randomUUID } = require('node:crypto')
const { deserialize, serialize } = require('node:v8')
const { setTimeout: sleep } = require('node:timers/promises')
const { createClient } = require('redis')
const scripts = require('./storage.cjs')
const { cacheObjectStore, INLINE_LIMIT, UPLOAD_LEASE_MS, objectReference, parseReference, placement } = require('./object-storage.cjs')
const { event } = require('../trace.cjs')

const KINDS = new Set(['PAGES', 'APP_PAGE', 'APP_ROUTE', 'FETCH', 'IMAGE'])
const ENCODED_LIMIT = 2 + 4 * Math.ceil(INLINE_LIMIT / 3)
const ENTRY_TTL = 24 * 60 * 60
const namespace = process.env.LOCAL_PROOF_NAMESPACE ?? 'local-proof'
if (!/^[a-z0-9-]{1,48}$/.test(namespace)) throw new Error('Invalid local proof namespace')
const prefix = `${namespace}:`
const objectStore = process.env.NEXT_PHASE !== 'phase-production-build' ? cacheObjectStore(process.env, namespace) : null
const reservationKey = (entry, token) => `${prefix}upload:${entry.slice(prefix.length)}:${token}`
const release = process.env.PROBE_RELEASE ?? 'release-a'
const releaseKey = createHash('sha256').update(release).digest('hex')
const sequence = `${prefix}sequence`
const epoch = `${prefix}epoch`
const tagKey = (name) => `${prefix}tag:${name}`
const keyFor = (kind, key, context) => {
  const scope = context.isFallback ? 'fallback' : 'regular'
  const digest = createHash('sha256').update(`${release}\0${scope}\0${key}`).digest('hex')
  return `${prefix}entry:${kind}:${releaseKey}:${digest}`
}
const stats = (eventName, details) => event(eventName, { family: 'local-proof', ...details })
const client = process.env.REDIS_URL && process.env.NEXT_PHASE !== 'phase-production-build' ? createClient({
  url: process.env.REDIS_URL,
  disableOfflineQueue: true,
  commandsQueueMaxLength: 16,
  commandOptions: { timeout: 600, rejectInFlight: true },
  socket: { connectTimeout: 500, reconnectStrategy: (attempt) => Math.min(100 + attempt * 50, 500) },
}) : null

let wasReady = false
let reconnects = 0
let fencedReconnects = 0
let pendingFence
let initialConnection

if (client) {
  client.on('error', () => {})
  client.on('ready', () => { wasReady = true })
  client.on('reconnecting', () => { if (wasReady) reconnects++ })
  initialConnection = client.connect().catch(() => {})
}

async function ready() {
  if (client && !wasReady) {
    await Promise.race([initialConnection, sleep(300, undefined, { ref: false })])
  }
  if (!client?.isReady) return false
  if (fencedReconnects === reconnects) return true
  // A repairing replica has no evidence about uncommitted changes made during
  // the cut. In this experiment a reconnect invalidates pre-cut cache entries
  // against the primary, even when their bytes and tag histories survive.
  if (!pendingFence) {
    const generation = reconnects
    pendingFence = client.incr(epoch).then((value) => {
      fencedReconnects = generation
      stats('reconnect-fence', { epoch: value })
    }).finally(() => { pendingFence = undefined })
  }
  await pendingFence
  return client.isReady && fencedReconnects === reconnects
}

function keys(tags) {
  const unique = [...new Set(tags)]
  if (unique.length > 64 || unique.some((tag) => typeof tag !== 'string' || Buffer.byteLength(tag) > 1024)) {
    throw new Error('Invalid local proof cache tags')
  }
  return unique.map(tagKey)
}

function inlineBytes(body) {
  if (!body?.startsWith('1:')) return null
  const bytes = Buffer.from(body.slice(2), 'base64')
  return bytes.length <= INLINE_LIMIT && bytes.toString('base64') === body.slice(2) ? bytes : null
}

function decode(bytes, kind) {
  const entry = deserialize(bytes)
  if (!entry || entry.value?.kind !== kind || !Number.isSafeInteger(entry.lastModified) || entry.lastModified < 1) return null
  const { value } = entry
  switch (kind) {
    case 'PAGES': return typeof value.html === 'string' && value.pageData ? entry : null
    case 'APP_PAGE': return typeof value.html === 'string' && (value.rscData === undefined || Buffer.isBuffer(value.rscData)) ? entry : null
    case 'APP_ROUTE': return Buffer.isBuffer(value.body) ? entry : null
    case 'FETCH': return typeof value.data?.body === 'string' && Number.isFinite(value.revalidate) ? entry : null
    case 'IMAGE': return Buffer.isBuffer(value.buffer) && typeof value.etag === 'string' &&
      typeof value.extension === 'string' && Number.isFinite(value.revalidate) ? entry : null
  }
}

module.exports = class LocalProofHandler {
  async get(key, context) {
    const kind = context.kind
    if (!KINDS.has(kind)) return null
    try {
      if (!await ready()) {
        if (client) stats('read', { kind, outcome: 'unavailable' })
        return null
      }
      const entryKey = keyFor(kind, key, context)
      const metadata = () => client.eval(scripts.read, {
        keys: [entryKey, epoch, ...keys([...(context.tags ?? []), ...(context.softTags ?? [])])],
        arguments: [String(ENCODED_LIMIT)],
      })
      let [state, body] = await metadata()
      let bytes = inlineBytes(body)
      const reference = parseReference(body)
      if (reference && objectStore) {
        bytes = await objectStore.read(entryKey, reference)
        if (!await ready()) return null
        // The tag state or the cache pointer may have changed during the download.
        const [current, pointer] = await metadata()
        if (pointer !== body) return null
        state = current
      }
      const entry = bytes ? decode(bytes, kind) : null
      if (state === 'stale' && kind !== 'FETCH') {
        // The singular return type cannot mark a route stale independently of
        // its persisted lifetime. Use a blocking miss for that experiment.
        stats('read', { kind, outcome: 'profile-miss' })
        return null
      }
      stats('read', { kind, outcome: entry ? state : body ? 'invalid' : state })
      return entry && state === 'stale' ? { ...entry, lastModified: 1 } : entry
    } catch (error) {
      if (client) stats('read', { kind, outcome: 'error', error: error.name })
      return null
    }
  }

  async set(key, value, context) {
    const kind = value?.kind
    if (!KINDS.has(kind) || !await ready()) return
    const bytes = serialize({ value, lastModified: Date.now(), cacheControl: context.cacheControl })
    const store = placement(kind, bytes.length, Boolean(objectStore))
    if (store === 'skip') {
      stats('write', { kind, outcome: 'oversized', bytes: bytes.length })
      return
    }
    const header = value.headers?.['x-next-cache-tags']
    const tags = [...(context.tags ?? []), ...(context.softTags ?? []), ...(value.tags ?? []),
      ...(typeof header === 'string' ? header.split(',').filter(Boolean) : [])]
    const entry = keyFor(kind, key, context)
    const token = randomUUID()
    const reservation = [entry, sequence, epoch, reservationKey(entry, token)]
    const entryKeys = [...reservation, ...keys(tags)]
    let body
    if (store === 'object') {
      try {
        const reserved = await client.eval(scripts.reserve, { keys: reservation, arguments: [String(UPLOAD_LEASE_MS)] })
        if (!reserved) return
        body = objectReference(token, bytes)
        if (!await objectStore.write(entry, parseReference(body), bytes) || !await ready()) return
      } catch (error) {
        stats('write', { kind, outcome: 'object-unavailable', error: error.name })
        return
      }
    } else {
      body = `1:${bytes.toString('base64')}`
    }
    const generation = await client.eval(scripts.write, {
      keys: entryKeys,
      arguments: [body, String(ENTRY_TTL), token],
    })
    stats('write', { kind, outcome: generation === -1 ? 'superseded' : 'committed', generation, store, bytes: bytes.length })
  }

  async revalidateTag(tags, profile) {
    if (!client) return
    const targets = keys([tags].flat())
    if (targets.length === 0) return
    const operation = randomUUID()
    let sent = false
    stats('invalidation', { operation, outcome: 'started', tagCount: targets.length })
    try {
      if (!await ready()) throw new Error('Valkey is unavailable')
      const expire = profile ? profile.expire : 0
      if (expire !== undefined && (!Number.isFinite(expire) || expire < 0)) throw new Error('Invalid tag expiry')
      sent = true
      const generation = await client.eval(scripts.expire, {
        keys: [`${prefix}receipt:${operation}`, sequence, ...targets],
        arguments: [expire === undefined ? '-1' : String(Math.ceil(expire * 1000))],
      })
      stats('invalidation', { operation, outcome: 'committed', generation })
    } catch (error) {
      stats('invalidation', { operation, outcome: sent ? 'unknown' : 'failed', error: error.name })
      throw error
    }
  }

  async collectObjects(grace) {
    if (!objectStore) return 0
    if (!await ready()) throw new Error('Cache metadata is unavailable for cleanup')
    return objectStore.collect((entry, token) => client.eval(scripts.referenced, {
      keys: [entry, reservationKey(entry, token)], arguments: [token],
    }), grace)
  }

  static close() {
    if (client?.isOpen) client.destroy()
  }

  resetRequestCache() {}
}
