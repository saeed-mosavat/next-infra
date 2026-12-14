import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runComparison } from './run.mjs'

test('production requests distinguish local Pages ISR hits from cross-replica reuse', async () => {
  const report = await runComparison({ candidate: 'native', suite: 'pages' })
  const { first, sameReplica, secondReplica, json } = report.pages
  for (const response of [first, sameReplica, secondReplica, json]) {
    assert.equal(response.status, 200)
    assert.match(response.marker, /^release-a\/pages\/runtime-pages\//)
  }
  assert.equal(first.marker, sameReplica.marker)
  assert.notEqual(first.marker, secondReplica.marker)
  assert.equal(secondReplica.marker, json.marker)
})

test('official Redis reproduces stale publication and stale recovery on eligible reads', async () => {
  const report = await runComparison({ candidate: 'official', suite: 'singular' })
  assert.equal(report.lateWriter.fromB.revision, 80)
  assert.equal(report.lateWriter.freshLookup.revision, 100)
  assert.equal(report.failedWriter.freshLookup.revision, 80)
  assert.equal(report.indexInterleaving.valuePublished, true)
  assert.equal(report.indexInterleaving.priceIndexed, false)
  assert.equal(report.indexInterleaving.after.revision, 100)
  assert.equal(report.outage.dispatched.status, 200)
  assert.ok(report.outage.dispatched.handlerTrace.some(({ event }) => event === 'throw'))
  assert.equal(report.outage.recovered.revision, 100)
  assert.equal(report.outage.reused.revision, 80)
})
