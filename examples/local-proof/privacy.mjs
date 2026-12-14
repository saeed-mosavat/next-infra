import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { serialize } from 'node:v8'

const surfaces = [
  { name: 'Pages SSR', path: '/local-proof-ssr', type: 'text/html' },
  { name: 'App HTML', path: '/local-proof-personal', type: 'text/html' },
  { name: 'App Flight', path: '/local-proof-personal', type: 'text/x-component', flight: true },
  { name: 'API', path: '/api/local-proof-personal', type: 'application/json' },
  { name: 'Pages preview', path: '/local-proof-preview', type: 'text/html', preview: true },
]

function send(url, path, options = {}) {
  return fetch(new URL(path, url), { ...options, redirect: 'manual', signal: AbortSignal.timeout(4_000) })
}

async function previewCookies(url, identity) {
  const response = await send(url, '/api/local-proof-preview', {
    method: 'POST', headers: { Cookie: `proof-user=${identity}` },
  })
  assert.equal(response.status, 204, 'enable Pages preview')
  const values = response.headers.getSetCookie().map((value) => value.split(';', 1)[0])
  assert.ok(values.some((value) => value.startsWith('__prerender_bypass=')))
  assert.ok(values.some((value) => value.startsWith('__next_preview_data=')))
  return values.join('; ')
}

export async function checkPrivacy({ a, b, backend }) {
  const run = randomUUID()
  const alice = `person-a-${run}`
  const bob = `person-b-${run}`
  const privateMarkers = [alice, bob].map((person) => `private-synthetic-proof-${person}`)
  const preview = new Map([[alice, await previewCookies(a, alice)], [bob, await previewCookies(b, bob)]])
  const actors = [[a, alice], [b, bob], [a, undefined], [b, undefined], [b, alice], [a, bob]]
  const results = []

  for (const surface of surfaces) {
    const observations = []
    for (const [url, identity] of actors) {
      const headers = {}
      if (identity) headers.Cookie = surface.preview ? preview.get(identity) : `proof-user=${identity}`
      if (surface.flight) headers.RSC = '1'
      let response = await send(url, surface.path, { headers })
      if (surface.flight) {
        assert.equal(response.status, 307)
        const redirected = new URL(response.headers.get('location'), url)
        assert.equal(redirected.origin, new URL(url).origin)
        assert.ok(redirected.searchParams.has('_rsc'))
        await response.body?.cancel()
        response = await send(url, redirected.pathname + redirected.search, { headers })
      }
      assert.equal(response.status, 200, surface.name)
      assert.ok(response.headers.get('content-type')?.startsWith(surface.type), surface.name)
      if (identity) assert.match(response.headers.get('cache-control') ?? '', /\bno-store\b/, surface.name)
      const content = await response.text()
      const expected = identity ? `private-synthetic-proof-${identity}` : 'anonymous-proof'
      assert.ok(content.includes(expected), `${surface.name} matched its synthetic session`)
      for (const marker of privateMarkers.filter((marker) => marker !== expected)) {
        assert.ok(!content.includes(marker), `${surface.name} had zero cross-session markers`)
      }
      observations.push({ replica: url === a ? 'A' : 'B', status: response.status,
        identity: identity === alice ? 'first' : identity === bob ? 'second' : 'anonymous' })
    }
    results.push({ name: surface.name, observations })
  }

  const keys = await backend.entries()
  let scanned = 0
  for (const key of keys) {
    const entry = await backend.entry(key)
    if (!entry) continue
    scanned++
    const bytes = serialize(entry)
    for (const marker of privateMarkers) {
      assert.ok(!bytes.includes(marker), 'Valkey had zero private fixture markers')
    }
  }
  assert.ok(scanned > 0, 'inspect at least one populated shared entry')
  return { results, sharedEntriesInspected: scanned, crossSessionMarkers: 0, privateMarkersInValkey: 0 }
}
