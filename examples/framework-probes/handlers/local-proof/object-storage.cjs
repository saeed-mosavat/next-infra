const { createHash } = require('node:crypto')
const { addAbortListener } = require('node:events')
const { DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } = require('@aws-sdk/client-s3')

const KiB = 1024
const MiB = KiB * KiB
const INLINE_LIMITS = { PAGES: 128 * KiB, APP_PAGE: 128 * KiB, APP_ROUTE: 64 * KiB, FETCH: 64 * KiB, IMAGE: 256 * KiB }
const INLINE_LIMIT = 2 * MiB
const OBJECT_LIMIT = 8 * MiB
const GRACE_MS = 60 * 60 * 1000
const UPLOAD_LEASE_MS = 5000
const REQUEST_MS = 900
const TOKEN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const HASH = /^[a-f0-9]{64}$/
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')

function placement(kind, size, hybrid) {
  if (!Object.hasOwn(INLINE_LIMITS, kind)) return 'skip'
  if (size <= (hybrid ? INLINE_LIMITS[kind] : INLINE_LIMIT)) return 'inline'
  return hybrid && size <= OBJECT_LIMIT ? 'object' : 'skip'
}

function objectReference(token, bytes) {
  return `2:${token}:${digest(bytes)}:${bytes.length}`
}

function parseReference(value) {
  const match = /^2:([^:]+):([^:]+):([0-9]{1,7})$/.exec(value ?? '')
  if (!match) return null
  const [, token, sha256, length] = match
  const size = Number(length)
  return TOKEN.test(token) && HASH.test(sha256) && size > 0 && size <= OBJECT_LIMIT ? { token, sha256, size } : null
}

function cacheObjectStore(env, namespace) {
  const endpoint = env.LOCAL_PROOF_S3_URL
  if (!endpoint) return null
  let url
  try { url = new URL(endpoint) } catch {
    throw new Error('Invalid runtime cache object storage configuration')
  }
  const bucket = env.LOCAL_PROOF_S3_BUCKET
  const accessKeyId = env.LOCAL_PROOF_S3_ACCESS_KEY_ID
  const secretAccessKey = env.LOCAL_PROOF_S3_SECRET_ACCESS_KEY
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash
      || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket ?? '') || !accessKeyId || !secretAccessKey) {
    throw new Error('Invalid runtime cache object storage configuration')
  }
  const client = new S3Client({
    endpoint, region: env.LOCAL_PROOF_S3_REGION ?? 'garage', forcePathStyle: true, maxAttempts: 1,
    credentials: { accessKeyId, secretAccessKey, sessionToken: env.LOCAL_PROOF_S3_SESSION_TOKEN },
    requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
  })
  const prefix = `cache/v1/${namespace}/`
  const entryPrefix = `${namespace}:entry:`
  const objectKey = (entry, token) => `${prefix}${entry.slice(entryPrefix.length).replaceAll(':', '/')}/${token}`
  const send = (Command, input, abortSignal = AbortSignal.timeout(REQUEST_MS)) =>
    client.send(new Command({ Bucket: bucket, ...input }), { abortSignal })
  let activeRequests = 0

  const store = {
    async read(entry, reference) {
      if (activeRequests >= 8) return null
      activeRequests++
      try {
        const deadline = AbortSignal.timeout(REQUEST_MS)
        const { Body, ContentLength } = await send(GetObjectCommand, { Key: objectKey(entry, reference.token) }, deadline)
        if (!Body || ContentLength !== reference.size) {
          Body?.destroy()
          return null
        }
        const abort = addAbortListener(deadline, () => Body.destroy(deadline.reason))
        const chunks = []
        let length = 0
        try {
          for await (const chunk of Body) {
            length += chunk.length
            if (length > reference.size) return null
            chunks.push(chunk)
          }
        } finally { abort[Symbol.dispose]() }
        const bytes = Buffer.concat(chunks, length)
        return length === reference.size && digest(bytes) === reference.sha256 ? bytes : null
      } finally { activeRequests-- }
    },

    async write(entry, pointer, bytes) {
      if (activeRequests >= 8) return false
      activeRequests++
      try {
        await send(PutObjectCommand, {
          Key: objectKey(entry, pointer.token), Body: bytes, ContentLength: bytes.length, ContentType: 'application/octet-stream',
        })
      } finally { activeRequests-- }
      return Boolean(await store.read(entry, pointer))
    },

    async collect(isReferenced, grace = GRACE_MS) {
      const cutoff = Date.now() - grace
      let deleted = 0
      let cursor
      do {
        const previous = cursor
        const page = await send(ListObjectsV2Command, { Prefix: prefix, ContinuationToken: cursor, MaxKeys: 100 })
        for (const { Key, LastModified } of page.Contents ?? []) {
          if (!Key?.startsWith(prefix) || !LastModified || LastModified.getTime() >= cutoff) continue
          const parts = Key.slice(prefix.length).split('/')
          const token = parts.pop()
          const [kind, ...identity] = parts
          if (!TOKEN.test(token) || !Object.hasOwn(INLINE_LIMITS, kind) || identity.length !== 2
              || !identity.every((part) => HASH.test(part))) continue
          if (await isReferenced(entryPrefix + parts.join(':'), token)) continue
          await send(DeleteObjectCommand, { Key })
          deleted++
        }
        cursor = page.IsTruncated ? page.NextContinuationToken : undefined
        if (page.IsTruncated && (!cursor || cursor === previous)) throw new Error('Invalid object listing continuation')
      } while (cursor)
      return deleted
    },
  }
  return store
}

module.exports = { cacheObjectStore, INLINE_LIMIT, UPLOAD_LEASE_MS, objectReference, parseReference, placement }
