const delegate = require('./upstream/plural.cjs')
const { describe, event, trace } = require('./trace.cjs')

module.exports = {
  get(key, softTags) {
    return trace('plural', 'get', () => delegate.get(key, softTags), key, { softTagCount: softTags?.length })
  },
  set(key, pending) {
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
