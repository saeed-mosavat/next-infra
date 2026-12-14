const { createHash } = require('node:crypto')

function describe(value) {
  if (value === undefined || value === null) return value ?? null
  if (typeof value !== 'object') return value
  return {
    keys: Object.keys(value),
    kind: value.kind ?? value.value?.kind,
    tagCount: value.tags?.length,
    softTagCount: value.softTags?.length,
    profile: value.profile,
    durations: value.durations,
    revalidate: value.revalidate,
    expire: value.expire,
    timestamp: value.timestamp,
  }
}

function event(event, fields = {}) {
  console.log('PROBE ' + JSON.stringify({ event, at: Date.now(), ...fields }))
}

function trace(family, method, implementation, key, input) {
  const identity = typeof key === 'string'
    ? (key.startsWith('/') ? key : createHash('sha256').update(key).digest('hex').slice(0, 16))
    : undefined
  const fields = { family, method, key: identity, tagCount: Array.isArray(key) ? key.length : undefined, ...input }
  event('call', fields)
  if (method === 'resetRequestCache') return implementation()
  return (async () => {
    try {
      if (process.env.PROBE_THROW === method) throw new Error('injected handler error')
      const result = await implementation()
      event('return', { ...fields, result: describe(result) })
      return result
    } catch (error) {
      event('throw', { ...fields, error: error.name, message: error.message === 'injected handler error' ? error.message : undefined })
      throw error
    }
  })()
}

module.exports = { describe, event, trace }
