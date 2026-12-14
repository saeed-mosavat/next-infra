const { createClient } = require('redis')
const { deserialize, serialize } = require('node:v8')

// A deliberately small comparison: atomic entry + index publication, atomic
// expiry, no pre-render token, persistence, object storage or local fallback.
const client = createClient({
  url: process.env.REDIS_URL,
  disableOfflineQueue: true,
  commandOptions: { timeout: 600, rejectInFlight: true },
})
client.on('error', () => {})
if (process.env.NEXT_PHASE !== 'phase-production-build') client.connect().catch(() => {})

const setScript = `
redis.call('SET', KEYS[1], ARGV[1])
for i = 2, #KEYS do redis.call('SADD', KEYS[i], KEYS[1]) end
return 1
`
const expireScript = `
for _, tag in ipairs(KEYS) do
  for _, key in ipairs(redis.call('SMEMBERS', tag)) do redis.call('DEL', key) end
  redis.call('DEL', tag)
end
return 1
`
const entry = (key) => `probe:${process.env.PROBE_RELEASE}:entry:${key}`
const tag = (name) => `probe:tag:${name}`

class Handler {
  async get(key) {
    if (!client.isReady) return null
    try {
      const value = await client.get(entry(key))
      return value ? deserialize(Buffer.from(value, 'base64')) : null
    } catch {
      return null
    }
  }

  async set(key, data, context) {
    if (!client.isReady || !data) return
    const header = data.headers?.['x-next-cache-tags'] ?? ''
    const tags = [...new Set([...(context?.tags ?? []), ...header.split(',').filter(Boolean)])]
    const value = serialize({ value: data, lastModified: Date.now(), tags }).toString('base64')
    await client.eval(setScript, { keys: [entry(key), ...tags.map(tag)], arguments: [value] })
  }

  async revalidateTag(tags) {
    if (!client.isReady) throw new Error('Valkey is unavailable')
    await client.eval(expireScript, { keys: [tags].flat().map(tag), arguments: [] })
  }

  resetRequestCache() {}
}

module.exports = Handler
