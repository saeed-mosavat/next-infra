import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { setTimeout as sleep } from 'node:timers/promises'

const require = createRequire(new URL('../framework-probes/package.json', import.meta.url))
const sharp = require('sharp')
const cacheLifetimeMs = 8_000

const variants = [
  { name: 'base', width: 64, quality: 75, accept: 'image/webp', type: 'image/webp' },
  { name: 'source', width: 64, quality: 75, accept: 'image/webp', type: 'image/webp', alternate: true },
  { name: 'width', width: 32, quality: 75, accept: 'image/webp', type: 'image/webp' },
  { name: 'quality', width: 64, quality: 60, accept: 'image/webp', type: 'image/webp' },
  { name: 'accept', width: 64, quality: 75, accept: 'image/png', type: 'image/png' },
]

function imagePath(slug, { width, quality }) {
  const source = '/api/image-source?' + new URLSearchParams({ slug })
  return '/_next/image?' + new URLSearchParams({ url: source, w: String(width), q: String(quality) })
}

async function observe(replica, path, accept, etag) {
  const headers = { Accept: accept }
  if (etag) headers['If-None-Match'] = etag
  const response = await replica.request(path, { headers, capture: true })
  const result = { status: response.status, type: response.type, etag: response.etag }
  if (response.status !== 200 || !response.type?.startsWith('image/')) return result
  const bytes = Buffer.from(response.bytes)
  const { width, height } = await sharp(bytes).metadata()
  return { ...result, width, height, sha256: createHash('sha256').update(bytes).digest('hex') }
}

function assertImage(image, variant) {
  assert.equal(image.status, 200, 'image HTTP status')
  assert.equal(image.type, variant.type, 'image MIME type')
  assert.equal(image.width, variant.width, 'decoded width')
  assert.equal(image.height, variant.width, 'decoded height')
  assert.ok(image.etag, 'image ETag')
}

export function observeImageCommits(backend) {
  return async (hash) => {
    for (const key of await backend.entries('IMAGE')) {
      const entry = await backend.entry(key)
      if (!entry || !Buffer.isBuffer(entry.data.buffer)) continue
      if (createHash('sha256').update(entry.data.buffer).digest('hex') === hash) {
        return { key, generation: entry.generation, epoch: entry.epoch }
      }
    }
  }
}

async function observeExpiry(replica, origin, slug) {
  const [base] = variants
  const path = imagePath(slug, base)
  const before = await origin.calls('image', slug)
  const first = await observe(replica, path, base.accept)
  assertImage(first, base)
  assert.equal(await origin.calls('image', slug), before + 1, 'one source call on first read')

  await sleep(cacheLifetimeMs + 250)
  const expired = await observe(replica, path, base.accept)
  assert.deepEqual(expired, first, 'expiry preserves the unchanged image')
  const deadline = performance.now() + 3_000
  let sourceCalls = await origin.calls('image', slug) - before
  while (sourceCalls === 1 && performance.now() < deadline) {
    await sleep(50)
    sourceCalls = await origin.calls('image', slug) - before
  }
  assert.equal(sourceCalls, 2, 'expiry triggers one source refresh')
  return { status: expired.status, sourceCalls }
}

// Replicas and the origin are observed through HTTP. The commit observer is a
// separate read of authoritative Valkey state supplied by the Compose runner.
export async function checkImages({ a, b, origin, restart, observeCommit, control, candidate, shared = false }) {
  const run = 'image-' + randomUUID()
  const report = { candidate, variants: [] }
  for (const variant of variants) {
    const slug = variant.alternate ? `${run}-alternate` : run
    const result = { name: variant.name, slug, path: imagePath(slug, variant), accept: variant.accept }
    report.variants.push(result)
    try {
      const before = await origin.calls('image', slug)
      result.first = await observe(a, result.path, result.accept)
      assertImage(result.first, variant)
      result.afterA = await origin.calls('image', slug) - before
      assert.equal(result.afterA, 1, 'one source call on A')

      if (observeCommit) result.commit = await observeCommit(result.first.sha256)
      if (shared && observeCommit) assert.ok(result.commit, 'matching optimized bytes committed to Valkey')
      if (!shared && observeCommit) assert.ok(!result.commit, 'local mode leaves no shared image entry')
      result.conditional = await observe(a, result.path, result.accept, result.first.etag)
      assert.ok([200, 304].includes(result.conditional.status), 'valid conditional image status')
      if (result.conditional.status === 200) assert.deepEqual(result.conditional, result.first, 'same conditional body')

      const expected = control?.variants.find(({ name }) => name === variant.name)
      if (expected?.first) {
        assert.deepEqual(result.first, expected.first, 'same representation as native')
        assert.equal(result.conditional.status, expected.conditional.status, 'same conditional status as native')
      }

      if (b) {
        result.fromB = await observe(b, result.path, result.accept)
        result.afterB = await origin.calls('image', slug) - before
        assert.deepEqual(result.fromB, result.first, 'B returns the same image as A')
        assert.equal(result.afterB, shared ? 1 : 2, 'expected origin calls after B reads')
      }
      result.status = shared && (!b || !result.commit || !restart) ? 'unrun' : 'pass'
    } catch (error) {
      result.status = 'fail'
      result.reason = error.message
    }
  }

  const [base, source] = report.variants
  if (base.first?.sha256 && source.first?.sha256 && base.first.sha256 === source.first.sha256) {
    source.status = 'fail'
    source.reason = 'Alternate source returned the same optimized bytes as the base source'
  }
  if (shared && restart && b) {
    const restarted = await restart()
    for (const result of report.variants.filter(({ status }) => status !== 'fail')) {
      try {
        const before = await origin.calls('image', result.slug)
        result.fromRestartedB = await observe(restarted, result.path, result.accept)
        assert.deepEqual(result.fromRestartedB, result.first, 'restarted B returns the same image')
        assert.equal(await origin.calls('image', result.slug), before, 'restarted B reuses the shared entry')
      } catch (error) {
        result.status = 'fail'
        result.reason = error.message
      }
    }
  }
  try {
    report.expiry = { ...await observeExpiry(a, origin, `${run}-expiry`), verdict: 'pass' }
  } catch (error) {
    report.expiry = { verdict: 'fail', reason: error.message }
  }
  return report
}
