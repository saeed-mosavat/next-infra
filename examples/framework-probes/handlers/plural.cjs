const { createHash } = require('node:crypto')
const delegate = require('./upstream/plural.cjs')
const { describe, event, trace } = require('./trace.cjs')

module.exports = {
  get(key, softTags) {
    return trace('plural', 'get', async () => {
      const entry = await delegate.get(key, softTags)
      // The reference handler rebuilds a finite stream from already buffered bytes.
      if (entry && process.env.PROBE_PLURAL === '1') {
        const [value, sample] = entry.value.tee()
        const digest = createHash('sha256')
        for await (const chunk of sample) digest.update(chunk)
        event('replayed-stream', { family: 'plural', sha256: digest.digest('hex') })
        return { ...entry, value }
      }
      return entry
    }, key, { softTagCount: softTags?.length })
  },
  set(key, pending) {
    if (process.env.PROBE_REJECT_PENDING === '1') {
      pending.catch(() => {})
      pending = Promise.reject(new Error('Rejected pending fixture entry'))
    }
    const entry = pending.then((value) => {
      event('pending-resolved', { family: 'plural', entry: describe(value) })
      return value
    }, (error) => {
      event('pending-rejected', { family: 'plural', error: error.name })
      throw error
    })
    // The delegate may return before observing the promise when offline.
    entry.catch(() => {})
    return trace('plural', 'set', () => delegate.set(key, entry), key, { pending: true })
  },
  refreshTags() {
    return trace('plural', 'refreshTags', () => delegate.refreshTags())
  },
  getExpiration(tags) {
    return trace('plural', 'getExpiration', () => delegate.getExpiration(tags), tags)
  },
  updateTags(tags, durations) {
    return trace('plural', 'updateTags', () => delegate.updateTags(tags, durations), tags, { durations })
  },
}
