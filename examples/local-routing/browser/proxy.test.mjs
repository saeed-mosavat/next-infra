import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { isIP } from 'node:net'
import { before, test } from 'node:test'
import {
  assertBackend, compose, counts, ctl, deployment, direct, evidence, hasApp, hasPages, origin, request, rolling, until,
} from './support.mjs'

before(async () => { await ctl('reset') })

test('a hintless public document reaches the active release', async () => {
  const response = await request('/')
  assert.equal(response.status, 200)
  assertBackend(response, 'a')
  assert.match(await response.text(), /data-release="a"/)
})

test('both frontends replace untrusted forwarding metadata', async () => {
  const rows = []
  for (const endpoint of [origin, rolling]) {
    const body = new FormData()
    body.set('draft', 'same-origin ordinary POST')
    const response = await fetch(`${endpoint}/api/ordinary`, {
      method: 'POST', body,
      headers: {
        forwarded: 'for=198.51.100.20;host=incorrect.invalid;proto=https',
        'x-forwarded-for': '198.51.100.20',
        'x-forwarded-host': 'incorrect.invalid',
        'x-forwarded-port': '443',
        'x-forwarded-proto': 'https',
        'x-forwarded-ssl': 'on',
      },
    })
    assert.equal(response.status, 200)
    const forwarded = (await response.json()).forwarding
    assert.equal(forwarded.forwarded, null)
    assert.ok(isIP(forwarded['x-forwarded-for']))
    assert.notEqual(forwarded['x-forwarded-for'], '198.51.100.20')
    assert.equal(forwarded['x-forwarded-host'], new URL(endpoint).host)
    assert.equal(forwarded['x-forwarded-port'], new URL(endpoint).port)
    assert.equal(forwarded['x-forwarded-proto'], 'http')
    assert.equal(forwarded['x-forwarded-ssl'], null)
    rows.push({ endpoint, forwarded })
  }
  await evidence('forwarded header trust', { rows })
})

test('unknown and conflicting selectors never reach an execution backend', async () => {
  const unknown = await request('/', { 'x-deployment-id': 'unknown' })
  assert.equal(unknown.status, 409)
  assert.equal(unknown.headers.get('x-routing-recovery'), 'reload')
  assert.equal(unknown.headers.get('x-routing-backend'), null)
  const conflict = await request('/_next/data/build-a/pages/prefetch.json', deployment('b'))
  assert.equal(conflict.status, 409)
  assert.equal(conflict.headers.get('x-routing-backend'), null)
  const duplicate = await request('/', [['x-deployment-id', 'deployment-a'], ['x-deployment-id', 'deployment-b']])
  assert.equal(duplicate.status, 409)
})

test('ambiguous hydrated mutations fail before choosing a backend', async () => {
  const before = await counts()
  for (const [path, selectors] of [
    ['/action', {}],
    ['/action', deployment('unknown')],
    ['/action', deployment('b')],
    ['/_next/data/build-b/pages/probe.json', deployment('a')],
  ]) {
    const response = await request(path, { ...selectors, 'next-action': 'unknown' }, { method: 'POST', body: '[]' })
    assert.equal(response.status, 409)
    assert.equal(response.headers.get('x-routing-recovery'), null)
    assert.equal(response.headers.get('x-routing-backend'), null)
  }
  const after = await counts()
  assert.deepEqual(after, before)
  await evidence('rejected mutation counters', { before, after })
})

test('Pages IDs agree with JSON and the rolling baseline lacks affinity', { skip: !hasPages }, async () => {
  await ctl('activate', 'b')
  const rows = []
  for (const id of ['a', 'b']) {
    const path = `/_next/data/build-${id}/pages/direct.json`
    const response = await request(path, { ...deployment(id), cookie: 'deployment=untrusted-cookie' })
    assert.equal(response.status, 200)
    assertBackend(response, id)
    assert.equal((await response.json()).pageProps.release, id)
    const other = id === 'a' ? 'b' : 'a'
    const mismatched = await fetch(`${direct[other]}${path}`)
    assert.equal(mismatched.status, 404)
    rows.push({ id, selected: response.headers.get('x-routing-backend'), status: response.status, mismatched: mismatched.status })
  }
  const baseline = []
  for (let i = 0; i < 4; i++) {
    const response = await fetch(`${rolling}/_next/data/build-a/pages/rolling.json`)
    baseline.push({ backend: response.headers.get('x-rolling-server'), status: response.status })
  }
  assert.ok(baseline.some(row => row.backend === 'a' && row.status === 200))
  assert.ok(baseline.some(row => row.backend === 'b' && row.status === 404))
  await evidence('Pages data and rolling baseline', { rows, baseline })
  await ctl('activate', 'a')
})

test('Flight without a query redirects to Flight on the same release', { skip: !hasApp }, async () => {
  await ctl('activate', 'b')
  const rows = []
  for (const id of ['a', 'b']) {
    const headers = { ...deployment(id), rsc: '1' }
    const first = await request(`/flight/redirect-${id}`, headers)
    assert.equal(first.status, 307)
    assertBackend(first, id)
    const target = new URL(first.headers.get('location'), 'http://localhost')
    assert.ok(target.searchParams.has('_rsc'))
    const flight = await request(`${target.pathname}${target.search}`, headers)
    assert.equal(flight.status, 200)
    assertBackend(flight, id)
    assert.match(flight.headers.get('content-type'), /text\/x-component/)
    assert.match(await flight.text(), new RegExp(`"data-release":"${id}"`))
    rows.push({ id, first: first.status, target: target.search, final: flight.status, media: flight.headers.get('content-type') })
  }
  await evidence('direct Flight redirect', { rows })
  await ctl('activate', 'a')
})

test('assets require a unique or validated matching selector', async () => {
  const shared = '/_next/static/routing/shared.js'
  await ctl('activate', 'b')
  assert.equal((await request(shared)).status, 404)
  assert.equal((await request(`${shared}?dpl=deployment-a`, deployment('b'))).status, 404)
  assert.equal((await request(`${shared}?dpl=deployment-a&dpl=deployment-b`)).status, 404)
  assert.equal((await request('/_next/static/routing/a.js?dpl=deployment-b')).status, 404)
  const rows = []
  for (const [url, id] of [[`${shared}?dpl=deployment-a`, 'a'], ['/_next/static/routing/b.js', 'b']]) {
    const response = await request(url)
    assert.equal(response.status, 200)
    assertBackend(response, id)
    const manifest = await (await fetch(`${direct[id]}/_routing/manifest.json`)).json()
    const hash = createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex')
    assert.equal(hash, manifest.assets[url.split('?')[0]])
    rows.push({ url, backend: response.headers.get('x-routing-backend'), hash })
  }
  await evidence('asset selectors', { rows })
  await ctl('activate', 'a')
})

test('count and time retirement, asset expiry and interrupted map recovery', async () => {
  await ctl('reset')
  for (const id of ['b', 'c', 'd']) await ctl('activate', id)
  assert.equal((await request('/', deployment('a'))).status, 409)
  assertBackend(await request('/', deployment('b')), 'b')
  assertBackend(await request('/', deployment('c')), 'c')
  assertBackend(await request('/'), 'd')
  const retiredAsset = await request('/_next/static/routing/a.js')
  assert.equal(retiredAsset.status, 200)
  assertBackend(retiredAsset, 'a')

  const staged = await ctl('interrupt', 'a')
  assert.equal(staged.active, 'd')
  assertBackend(await request('/'), 'd')
  await compose('restart', 'proxy')
  const readyAfterRestart = await until(async () => {
    try {
      const response = await request('/')
      return response.ok && response
    } catch { return false }
  }, 'restarted HAProxy')
  assertBackend(readyAfterRestart, 'd')
  assert.equal((await request('/', deployment('a'))).status, 409)

  await ctl('reset')
  await ctl('activate', 'b', '3', '6')
  assertBackend(await request('/', deployment('a')), 'a')
  await compose('stop', 'control')
  try {
    await until(async () => (await request('/', deployment('a'))).status === 409, 'execution retirement with controller stopped')
    assert.equal((await request('/_next/static/routing/a.js')).status, 200)
    await until(async () => (await request('/_next/static/routing/a.js')).status === 404, 'independent asset expiry with controller stopped')
    await evidence('retirement and map recovery', { count: ['d active', 'b/c retained', 'a assets only'], staged, firstReadyBackend: readyAfterRestart.headers.get('x-routing-backend'), executionSeconds: 3, assetSeconds: 6 })
  } finally {
    await compose('start', 'control')
    await until(async () => {
      try { return await ctl('status') } catch { return false }
    }, 'routing controller')
    await ctl('reset')
  }
})
