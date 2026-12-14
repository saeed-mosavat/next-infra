import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { checkTimedPages } from './timed-pages.mjs'
import { httpReplica } from './http.mjs'
import { observeValkey } from './backend.mjs'
import { checkReuse } from './workload.mjs'
import { checkCorruption, checkInterruptedCommands, checkInvalidation, checkJoin, checkOutages, prepareSeed, recordColdSeed, runLateWriters } from './invalidation.mjs'
import { checkTransport } from './transport.mjs'
import { checkImages, observeImageCommits } from './images.mjs'
import { checkPrivacy } from './privacy.mjs'
import { checkTaggedOutput } from './tagged-output.mjs'
import { checkOriginBudget } from './origin-budget.mjs'

const require = createRequire(new URL('../framework-probes/package.json', import.meta.url))
const { createClient } = require('redis')
const client = createClient({ url: 'redis://valkey:6379', socket: { connectTimeout: 1000, reconnectStrategy: false } })
const backend = observeValkey(client, 'local-proof')
const a = httpReplica('A', 'http://a:3000')
const b = httpReplica('B', 'http://b:3000')
const c = httpReplica('C', 'http://c:3000')
const native = httpReplica('native', 'http://native:3000')
const gateway = httpReplica('gateway', 'http://gateway:8080')
const originHttp = httpReplica('origin', 'http://origin:9000')

async function control(operation, params, method = 'POST') {
  const result = await originHttp.request(`/control/${operation}?${new URLSearchParams(params)}`, { method })
  assert.equal(result.status, 200, `origin ${operation} control`)
  return result.json
}

const origin = {
  calls: (family, slug) => control('calls', { family, slug }, 'GET').then(({ count }) => count),
  edit: (slug) => control('edit', { slug }),
  async pause(slug) {
    await control('hold', { slug })
    return (error = false) => control('release', { slug, error })
  },
}
const gates = Object.fromEntries(['a', 'b', 'c'].map((replica) => {
  const action = (name) => control('gate', { replica, action: name })
  return [replica, {
    disconnect: () => action('disconnect'),
    restore: () => action('restore'),
    loseInvalidationReply: () => action('lose-invalidation-reply'),
    pauseLookup: () => action('pause-lookup'),
    pauseWrite: () => action('pause-write'),
    commandReached: () => action('command-reached'),
    resumeCommand: () => action('resume-command'),
  }]
}))
const report = { node: process.version, topology: 'compose', valkey: null }

client.on('error', () => {})
await client.connect()
try {
  report.valkey = /valkey_version:([^\r\n]+)/.exec(await client.info('server'))?.[1]
  assert.equal(report.valkey, '9.2.2')
  switch (process.argv[2]) {
    case 'before-join': {
      report.cleanSeed = await recordColdSeed({ a, origin, backend })
      report.native = await checkReuse({ a: native, b: native, origin, candidate: 'native' })
      report.shared = await checkReuse({ a, b, origin, backend, candidate: 'local-proof' })
      report.timedPages = await checkTimedPages({ a, b, origin, backend })
      report.privacy = await checkPrivacy({ a: 'http://a:3000', b: 'http://b:3000', backend })
      report.gateway = await Promise.all(['a', 'b', 'native'].map(async (replica) => {
        const response = await gateway.request('/api/probe-ready', { headers: { 'X-Proof-Replica': replica } })
        assert.equal(response.status, 204)
        assert.equal(response.backend, replica)
        return response
      }))
      report.invalidation = await checkInvalidation({ a, b, origin, backend })
      report.taggedOutput = await checkTaggedOutput({ a, b, origin, backend })
      report.corruption = await checkCorruption({ a, b, origin, backend })
      report.outages = await checkOutages({ a, b, origin, backend, gates, gateway })
      report.interrupted = await checkInterruptedCommands({ a, b, origin, backend, gates })
      report.seed = await prepareSeed({ a, b, origin, backend, key: report.cleanSeed.key })
      report.lateWriters = await runLateWriters({ a, b, origin, backend })
      report.transport = await checkTransport({
        direct: { url: 'http://a:3000' },
        proxy: { url: 'http://gateway:8080', headers: { 'X-Proof-Replica': 'a' } },
        origin,
      })
      const control = await checkImages({ a: native, origin, candidate: 'native' })
      const local = await checkImages({ a, b, origin, candidate: 'local-proof local image', control,
        observeCommit: observeImageCommits(backend) })
      report.images = { control, local }
      assert.deepEqual((await backend.entries('IMAGE')), [], 'shared page cache leaves images local')
      for (const result of [control, local]) {
        assert.ok(result.variants.every(({ status }) => status === 'pass'), JSON.stringify(result))
        assert.equal(result.expiry.verdict, 'pass', JSON.stringify(result.expiry))
      }
      break
    }
    case 'after-join': {
      const response = await c.request('/api/probe-ready')
      assert.equal(response.status, 204)
      report.joined = response
      report.evidence = await checkJoin({ c, backend, origin })
      report.originBudget = await checkOriginBudget({ gateway, gates, origin })
      break
    }
    default: throw new Error('Expected before-join or after-join')
  }
  process.stdout.write(JSON.stringify(report, null, 2) + '\n')
} finally { client.destroy() }
