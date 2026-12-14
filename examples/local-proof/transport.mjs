import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { until } from '../framework-probes/probe/lab.mjs'

const diagnosticsPath = '/api/local-proof-transport'
const cookie = 'next-infra-proof=seen'
const location = diagnosticsPath + '?arrived=1'
const forgedHeaders = {
  Forwarded: 'for=192.0.2.1;host=forged.invalid;proto=https',
  'X-Forwarded-For': '192.0.2.1',
  'X-Forwarded-Host': 'forged.invalid',
  'X-Forwarded-Port': '9999',
  'X-Forwarded-Proto': 'https',
}

function request(target, path, headers) {
  return fetch(new URL(path, target.url), {
    headers: { ...target.headers, ...headers },
    redirect: 'manual', signal: AbortSignal.timeout(5_000),
  })
}

async function checkHeaders(target, proxied) {
  const endpoint = new URL(target.url)
  const redirect = await request(target, diagnosticsPath + '?redirect=1')
  assert.equal(redirect.status, 307)
  assert.equal(redirect.headers.get('location'), location)
  await redirect.body?.cancel()

  const response = await request(target, location, {
    Cookie: cookie, Origin: endpoint.origin, ...(proxied && forgedHeaders),
  })
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type'), /^application\/json\b/)
  assert.equal(response.headers.get('cache-control'), 'private, no-store')
  assert.equal(response.headers.get('set-cookie'), `${cookie}; Path=/; HttpOnly; SameSite=Lax`)
  const forwarded = await response.json()
  assert.equal(forwarded.cookie, cookie)
  assert.equal(forwarded.origin, endpoint.origin)
  assert.equal(forwarded.host, endpoint.host)
  if (proxied) {
    assert.equal(forwarded.forwarded, null)
    assert.ok(forwarded['x-forwarded-for'] && !forwarded['x-forwarded-for'].includes('192.0.2.1'))
    assert.equal(forwarded['x-forwarded-host'], endpoint.host)
    assert.equal(forwarded['x-forwarded-port'], endpoint.port || '80')
    assert.equal(forwarded['x-forwarded-proto'], 'http')
  }
  return { redirect: redirect.status, location, status: response.status,
    mediaType: response.headers.get('content-type'), backend: response.headers.get('x-proof-backend'), forwarded }
}

async function checkStream(target, origin) {
  const slug = 'stream-' + randomUUID()
  const release = await origin.pause(slug)
  let reader
  let released = false
  try {
    const response = await request(target, '/local-proof-stream?slug=' + slug)
    assert.equal(response.status, 200)
    const mediaType = response.headers.get('content-type')
    assert.match(mediaType, /^text\/html\b/)
    reader = response.body.getReader()
    const decoder = new TextDecoder()
    let html = ''
    while (!html.includes('data-stream-shell="pending"')) {
      const { done, value } = await reader.read()
      assert.equal(done, false, 'stream completed before delivering its pending shell')
      html += decoder.decode(value, { stream: true })
    }
    const complete = `data-origin-complete="${slug}/100"`
    assert.ok(!html.includes(complete), 'resolved content arrived while the origin was blocked')
    await until(async () => await origin.calls('stream', slug) === 1, 'stream render reaching the origin')
    await release()
    released = true
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      html += decoder.decode(value, { stream: true })
    }
    html += decoder.decode()
    assert.ok(html.includes(complete), 'completed stream carries the origin revision')
    return { status: response.status, mediaType, backend: response.headers.get('x-proof-backend'),
      shellBeforeOriginRelease: true, sourceCalls: await origin.calls('stream', slug) }
  } finally {
    if (!released) await release()
    await reader?.cancel().catch(() => {})
  }
}

async function checkFlight(target) {
  const path = '/local-proof-stream?slug=flight-' + randomUUID()
  const headers = { RSC: '1' }
  const first = await request(target, path, headers)
  assert.equal(first.status, 307)
  const redirected = new URL(first.headers.get('location'), target.url)
  assert.equal(redirected.origin, new URL(target.url).origin)
  assert.ok(redirected.searchParams.has('_rsc'))
  await first.body?.cancel()
  const final = await request(target, redirected.pathname + redirected.search, headers)
  assert.equal(final.status, 200)
  const mediaType = final.headers.get('content-type')
  assert.match(mediaType, /^text\/x-component\b/)
  assert.match(await final.text(), /data-origin-complete/)
  return { redirect: first.status, status: final.status, mediaType, backend: final.headers.get('x-proof-backend') }
}

export async function checkTransport({ direct, proxy, origin }) {
  const report = {}
  for (const [label, target] of [['direct', direct], ['proxy', proxy]]) {
    if (!target) continue
    report[label] = {
      http: await checkHeaders(target, label === 'proxy'),
      stream: await checkStream(target, origin),
      flight: await checkFlight(target),
    }
  }
  if (direct && proxy) {
    const slug = 'transport-image-' + randomUUID()
    const path = '/_next/image?' + new URLSearchParams({ url: `/api/image-source?slug=${slug}`, w: '64', q: '75' })
    const images = []
    for (const target of [direct, proxy]) {
      const response = await request(target, path, { Accept: 'image/webp' })
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('content-type'), 'image/webp')
      const bytes = Buffer.from(await response.arrayBuffer())
      images.push({ status: response.status, mediaType: 'image/webp', etag: response.headers.get('etag'),
        sha256: createHash('sha256').update(bytes).digest('hex') })
    }
    assert.deepEqual(images[0], images[1], 'direct and proxied image representations match')
    const sourceCalls = await origin.calls('image', slug)
    assert.equal(sourceCalls, 1, 'proxied request reuses the same optimizer entry')
    report.image = { direct: images[0], proxy: images[1], sourceCalls }
  }
  return report
}
