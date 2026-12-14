import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runComparison } from './run.mjs'

test('C06 probes shared Cache Components and withholds support for lost tag history', async () => {
  const report = await runComparison({ candidate: 'official', suite: 'plural' })
  const { c06 } = report

  for (const kind of ['default', 'remote']) {
    assert.equal(c06.checks[kind].streamReplay, 'pass')
    assert.equal(c06.checks[kind].explicitTags, 'pass')
    assert.equal(c06.checks[kind].softTags, 'pass')
    assert.equal(c06.checks[kind].cacheLife, 'pass')
    assert.equal(c06.checks[kind].lostTagHistory, 'fail')
  }
  assert.equal(c06.checks.renderRejection, 'pass')
  assert.equal(c06.checks.rejectedPending, 'pass')
  assert.equal(c06.checks.dynamicHole, 'pass')
  assert.equal(c06.checks.privateExclusion, 'pass')
  assert.equal(c06.checks.hybridBuild, 'pass')
  assert.deepEqual(c06.privateCacheCommands, { get: 0, mget: 0, set: 0 })
  assert.equal(c06.checks.invalidationReceipt, 'pass')
  assert.equal(c06.checks.invalidationFailure, 'fail')
  assert.equal(c06.productionSupport, 'blocked')
})
