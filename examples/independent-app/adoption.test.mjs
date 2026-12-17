import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'

const app = (replica) => `http://${replica}:3000`
const timeout = () => ({ signal: AbortSignal.timeout(2000) })

async function ready() {
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      const responses = await Promise.all(['a', 'b', 'origin'].map((host) =>
        fetch(host === 'origin' ? 'http://origin:9000/reads' : app(host), timeout())))
      if (responses.every((response) => response.ok)) return
    } catch {}
    await sleep(1000)
  }
  throw new Error('fixture services did not become ready')
}

async function reads(url) {
  const response = await fetch(url, timeout())
  assert.equal(response.status, 200)
  return (await response.json()).reads
}

test('standalone replicas both load the packed handler and share invalidation', async () => {
  await ready()
  const first = await reads(app('a') + '/api/catalog')
  assert.equal(first, 1)
  assert.equal(await reads(app('b') + '/api/catalog'), first)
  const invalidation = await fetch(app('b') + '/api/invalidate', { ...timeout(), method: 'POST' })
  assert.equal(invalidation.status, 204)
  assert.equal(await reads(app('a') + '/api/catalog'), first + 1)
  assert.equal(await reads(app('b') + '/api/catalog'), first + 1)
  assert.equal(await reads('http://origin:9000/reads'), first + 1)
})
