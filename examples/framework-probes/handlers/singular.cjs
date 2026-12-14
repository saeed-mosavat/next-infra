const { describe, event, trace } = require('./trace.cjs')

const adapters = {
  official: () => require('./upstream/singular.cjs'),
  forte: () => require('./forte.cjs'),
  experimental: () => require('./experimental.cjs'),
}
const Candidate = adapters[process.env.PROBE_CANDIDATE]()

module.exports = class CacheHandler {
  constructor(options) {
    event('constructor', { family: 'singular', options: describe(options) })
    this.delegate = new Candidate(options)
  }

  get(key, context) {
    return trace('singular', 'get', () => this.delegate.get(key, context), key, { context: describe(context) })
  }

  set(key, value, context) {
    return trace('singular', 'set', () => this.delegate.set(key, value, context), key, {
      value: describe(value), context: describe(context),
    })
  }

  revalidateTag(tags, profile) {
    return trace('singular', 'revalidateTag', () => this.delegate.revalidateTag(tags, profile), tags, { profile })
  }

  resetRequestCache() {
    return trace('singular', 'resetRequestCache', () => this.delegate.resetRequestCache?.())
  }
}
