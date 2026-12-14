import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const before = JSON.parse(await readFile('/evidence/before-join.json', 'utf8'))
const lines = (await readFile('/evidence/compose.log', 'utf8')).split('\n')
const traces = lines.flatMap((line) => {
  const match = /^(\S+)\s+\|\s+PROBE (.*)$/.exec(line)
  return match ? [{ service: match[1], ...JSON.parse(match[2]) }] : []
})
const events = traces.filter(({ family }) => family === 'local-proof')
const invalidations = events.filter(({ event }) => event === 'invalidation')

const evidence = [
  ...Object.values(before.invalidation).map(({ commit }) => commit),
  ...before.taggedOutput.map(({ commit }) => commit),
  before.outages.isolated.afterImmediate.commit, before.outages.isolated.afterMax.commit,
  before.outages.mutationCut.partialCommit,
]
for (const { operation, generation } of evidence) {
  assert.ok(invalidations.some((trace) => trace.operation === operation &&
    trace.generation === generation && trace.outcome === 'committed'), `diagnostics match Valkey receipt ${operation}`)
}
const lost = before.interrupted.lostAcknowledgment.authoritative.operation
assert.deepEqual(invalidations.filter(({ operation }) => operation === lost).map(({ outcome }) => outcome),
  ['started', 'unknown'], 'lost acknowledgement produces no handler success receipt')
const refused = invalidations.filter(({ outcome }) => outcome === 'failed')
assert.ok(refused.length >= 2)
for (const { operation } of refused) {
  assert.ok(!invalidations.some((trace) => trace.operation === operation && trace.outcome === 'committed'))
}
const action = traces.filter(({ event, slug }) => event === 'action-read' && slug === 'same-action-read')
assert.deepEqual(action.map(({ revision }) => revision), [80])
assert.ok(!events.some(({ kind }) => kind === 'IMAGE'), 'no shared image handler calls in local image mode')

const outcomes = {}
for (const { event, outcome } of events) {
  if (!outcome) continue
  const key = `${event}:${outcome}`
  outcomes[key] = (outcomes[key] ?? 0) + 1
}
console.log(JSON.stringify({ outcomes, action, lostAcknowledgment: lost, refused: refused.length,
  sharedImageCallsInLocalMode: 0 }, null, 2))
