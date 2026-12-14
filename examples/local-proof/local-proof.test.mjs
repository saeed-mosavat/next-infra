import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startHostLab } from './host.mjs'
import { checkReuse } from './workload.mjs'

test('standalone replicas share public Pages, App, route and fetch output through Valkey', { timeout: 120_000 }, async () => {
  const lab = await startHostLab()
  try {
    const result = await checkReuse(lab)
    assert.deepEqual(Object.keys(result), ['pages', 'app', 'route', 'fetch', 'no-store'])
  } finally {
    await lab.stop()
  }
})
