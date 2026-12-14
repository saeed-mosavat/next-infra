import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright-core'
import { assertBackend, counts, ctl, deployment, direct, evidence, hasApp, hasPages, origin, request, until } from './support.mjs'

let browser
const loadedScripts = new WeakMap()
before(async () => {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined })
})
after(async () => { await browser?.close() })

async function open(context, path, release) {
  const page = await context.newPage()
  const scripts = new Set()
  page.on('request', request => {
    if (request.resourceType() === 'script') scripts.add(new URL(request.url()).pathname)
  })
  loadedScripts.set(page, scripts)
  const response = await page.goto(`${origin}${path}`)
  assert.equal(response.status(), 200)
  assertBackend(response, release)
  assert.equal(await page.locator('main').getAttribute('data-release'), release)
  const script = page.locator('script[src*="dpl="]').first()
  const bundledDeployment = new URL(await script.getAttribute('src'), origin).searchParams.get('dpl')
  assert.equal(bundledDeployment, `deployment-${release}`)
  if (path.startsWith('/pages/')) {
    const data = JSON.parse(await page.locator('#__NEXT_DATA__').textContent())
    assert.equal(data.buildId, `build-${release}`)
  }
  return page
}

async function verifyNavigation(page, router, release, checkpoint) {
  const source = await page.locator('main').getAttribute('data-slug')
  const app = router === 'Flight'
  const rows = []
  for (const verb of ['prefetch', 'navigate']) {
    const link = page.getByRole('link', { name: `${router} ${verb}` })
    const target = `${new URL(page.url()).pathname}-${verb}`
    const outcome = page.waitForResponse(response => {
      const url = new URL(response.url())
      if (app) return url.pathname === target && response.request().headers().rsc === '1' && response.status() !== 307
      return url.pathname.includes('/_next/data/') && url.pathname.endsWith(`/${source}-${verb}.json`)
    }, { timeout: 10000 })
    if (verb === 'prefetch') {
      await page.getByRole('button', { name: `Show ${router} prefetch` }).click()
    } else {
      await link.evaluate(element => element.click())
    }
    const response = await outcome
    assert.equal(response.status(), 200)
    assertBackend(response, release)
    const headers = await response.request().allHeaders()
    const media = response.headers()['content-type']
    const body = await response.text()
    if (app) {
      assert.equal(headers['x-deployment-id'], `deployment-${release}`)
      assert.match(media, /text\/x-component/)
      assert.ok(new URL(response.url()).searchParams.has('_rsc'))
      assert.match(body, new RegExp(`"data-release":"${release}"`))
    } else {
      assert.match(new URL(response.url()).pathname, new RegExp(`/_next/data/build-${release}/`))
      assert.equal(JSON.parse(body).pageProps.release, release)
    }
    rows.push({
      verb, url: new URL(response.url()).pathname + new URL(response.url()).search,
      backend: response.headers()['x-routing-backend'], status: response.status(), media,
      deployment: headers['x-deployment-id'], rsc: headers.rsc, prefetch: headers['next-router-prefetch'],
      segmentPrefetch: headers['next-router-segment-prefetch'], release,
    })
    if (verb === 'navigate') {
      await page.waitForURL(`${origin}${target}`)
      await page.locator(`main[data-slug="${source}-navigate"]`).waitFor()
      assert.equal(await page.locator('main').getAttribute('data-release'), release)
    }
  }
  await evidence(`${router} browser prefetch/navigation`, { checkpoint, rows })
}

async function coldChunk(page, release, useQuery) {
  const path = await page.locator('main').getAttribute('data-lazy-asset')
  const url = `${origin}${path}${useQuery ? `?dpl=deployment-${release}` : ''}`
  const result = page.waitForResponse(url)
  await page.evaluate(source => new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = source
    script.onload = resolve
    script.onerror = reject
    document.head.append(script)
  }), url)
  const response = await result
  assert.equal(response.status(), 200)
  assertBackend(response, release)
  assert.equal(await page.evaluate(() => window.routingChunk), release)
  const manifest = await (await fetch(`${direct[release]}/_routing/manifest.json`)).json()
  const hash = createHash('sha256').update(await response.body()).digest('hex')
  assert.equal(hash, manifest.assets[path])
  await evidence('browser cold chunk', { path, release, selector: useQuery ? 'deployment query' : 'unique manifest', hash })
}

async function emittedChunk(page, release) {
  const alreadyRequested = new Set(loadedScripts.get(page))
  const fetched = page.waitForResponse(response => {
    const url = new URL(response.url())
    return response.request().resourceType() === 'script' && /^\/_next\/static\/chunks\/routing-lazy[.-]/.test(url.pathname)
  }, { timeout: 10000 })
  await page.getByRole('button', { name: 'Load emitted release chunk' }).click()
  const response = await fetched
  const url = new URL(response.url())
  assert.equal(alreadyRequested.has(url.pathname), false)
  assert.equal(response.status(), 200)
  assertBackend(response, release)
  await page.locator(`output[data-emitted-release="${release}"]`).waitFor()
  const manifest = await (await fetch(`${direct[release]}/_routing/manifest.json`)).json()
  const hash = createHash('sha256').update(await response.body()).digest('hex')
  assert.equal(hash, manifest.assets[url.pathname])
  await evidence('browser cold emitted Next.js chunk', { path: url.pathname, deploymentQuery: url.searchParams.get('dpl'), backend: response.headers()['x-routing-backend'], release, hash })
}

function documentNavigations(page) {
  const destinations = []
  page.on('request', request => {
    if (request.isNavigationRequest() && request.resourceType() === 'document' && request.frame() === page.mainFrame()) {
      destinations.push(request.url())
    }
  })
  return destinations
}

async function conflictingNavigation(page, router) {
  const link = page.getByRole('link', { name: `${router} navigate` })
  const target = new URL(await link.getAttribute('href'), origin).pathname
  const flight = router === 'Flight'
  const path = flight ? target : `/_next/data/build-b${target}.json`
  await page.route(url => url.pathname === path && (!flight || url.searchParams.has('_rsc')), route => {
    const headers = { ...route.request().headers(), 'x-deployment-id': flight ? 'deployment-b, deployment-d' : 'deployment-d' }
    return route.continue({ headers })
  })
  const destinations = documentNavigations(page)
  const conflict = page.waitForResponse(response => response.status() === 409)
  await link.evaluate(element => element.click())
  const rejection = await conflict
  assert.equal(rejection.headers()['x-routing-recovery'], 'reload')
  assert.equal(rejection.headers()['x-routing-backend'], undefined)
  await page.locator('main[data-release="d"]').waitFor()
  assert.equal(destinations.length, 1)
  await evidence(`${router} conflicting navigation recovery`, { rejected: rejection.status(), reloads: destinations.length, release: 'd' })
}

for (const [router, base, enabled] of [['Pages', '/pages', hasPages], ['Flight', '/flight', hasApp]]) {
  test(`${router} tabs keep their release through activation and rollback`, { skip: !enabled }, async () => {
    await ctl('reset')
    const context = await browser.newContext()
    context.setDefaultTimeout(10000)
    const unexpected = []
    context.on('response', response => {
      const url = new URL(response.url())
      if (response.status() >= 500 || (url.pathname.startsWith('/_next/static/') && response.status() >= 400)) {
        unexpected.push(`${response.status()} ${url.pathname}`)
      }
    })
    try {
      const a = await open(context, `${base}/from-a`, 'a')
      await context.addCookies([{ name: 'deployment', value: 'a', url: origin }])
      await ctl('activate', 'b')
      const b = await open(context, `${base}/from-b`, 'b')
      await coldChunk(a, 'a', true)
      await emittedChunk(a, 'a')
      await verifyNavigation(a, router, 'a', 'B active')
      await verifyNavigation(b, router, 'b', 'B active')
      await context.addCookies([{ name: 'deployment', value: 'b', url: origin }])
      await ctl('activate', 'a')
      await open(context, `${base}/new-on-a`, 'a')
      await coldChunk(b, 'b', false)
      await emittedChunk(b, 'b')
      await verifyNavigation(a, router, 'a', 'A active again')
      await verifyNavigation(b, router, 'b', 'A active again')
      assert.deepEqual(unexpected, [])
      await evidence(`${router} normal workload`, { unexpected5xx: 0, missingAssets: 0 })

      await a.getByLabel('Unsaved draft').fill('old-tab-only')
      const destinations = documentNavigations(a)
      for (const id of ['b', 'c', 'd']) await ctl('activate', id)
      const expiredResponse = a.waitForResponse(response => response.status() === 409)
      await a.getByRole('link', { name: `${router} navigate` }).evaluate(element => element.click())
      const rejection = await expiredResponse
      assert.equal(rejection.headers()['x-routing-recovery'], 'reload')
      await a.locator('main[data-release="d"]').waitFor()
      assert.equal(await a.getByLabel('Unsaved draft').inputValue(), '')
      assert.equal(destinations.length, 1)
      await evidence(`${router} stale tab recovery`, { rejected: rejection.status(), reloads: destinations.length, release: 'd', unsavedDraft: 'lost' })
      await conflictingNavigation(b, router)
    } finally {
      await context.close()
      await ctl('reset')
    }
  })
}

function actionRequest(request) {
  return request.method() === 'POST' && request.headers()['next-action'] !== undefined
}

function isAction(response) {
  return actionRequest(response.request())
}

async function expectIncrement(before, release, field = 'action') {
  const after = await until(async () => {
    const current = await counts()
    return current.some(({ release: id, [field]: count }, index) => id === release && count > before[index][field]) && current
  }, `release ${release} ${field} mutation`)
  const expected = before.map(row => ({ ...row, [field]: row[field] + Number(row.release === release) }))
  assert.deepEqual(after, expected)
  return after
}

test('hydrated action mutations stay on their tab release and are never replayed', { skip: !hasApp }, async () => {
  await ctl('reset')
  const context = await browser.newContext()
  context.setDefaultTimeout(10000)
  try {
    const a = await open(context, '/action', 'a')
    await context.addCookies([{ name: 'deployment', value: 'a', url: origin }])
    await ctl('activate', 'b')
    const b = await open(context, '/action', 'b')
    const accepted = []
    let actionA
    for (const [page, release] of [[a, 'a'], [b, 'b'], [b, 'b'], [a, 'a']]) {
      if (accepted.length === 2) await ctl('activate', 'a')
      const before = await counts()
      const response = page.waitForResponse(isAction, { timeout: 10000 })
      await page.getByRole('button', { name: 'Submit mutation' }).click()
      const action = await response
      assert.equal(action.status(), 200)
      assertBackend(action, release)
      assert.equal(action.request().headers()['x-deployment-id'], `deployment-${release}`)
      if (release === 'a') actionA = action.request().headers()['next-action']
      const after = await expectIncrement(before, release)
      accepted.push({ release, status: action.status(), backend: action.headers()['x-routing-backend'], before, after })
    }
    await evidence('hydrated actions before and after rollback', { accepted })

    const before = await counts()
    await b.getByLabel('Delay response').check()
    let attempts = 0
    await b.route(`${origin}/action`, async route => {
      if (!actionRequest(route.request()) || ++attempts > 1) return route.continue()
      const upstream = await route.fetch({ maxRetries: 0 })
      assert.equal(upstream.status(), 200)
      await route.abort('connectionreset')
    })
    const lost = b.waitForEvent('requestfailed', { predicate: actionRequest, timeout: 10000 })
    await b.getByRole('button', { name: 'Submit mutation' }).click()
    const committed = await expectIncrement(before, 'b')
    const failure = (await lost).failure().errorText
    await sleep(250)
    const after = await counts()
    assert.equal(attempts, 1)
    assert.deepEqual(after, committed)
    await evidence('lost hydrated action response', { release: 'b', failure, attempts, before, committed, after })

    for (const id of ['b', 'c', 'd']) await ctl('activate', id)
    const expired = await request('/action', { ...deployment('a'), 'next-action': actionA }, { method: 'POST', body: '[]' })
    assert.equal(expired.status, 409)
    assert.equal(expired.headers.get('x-routing-backend'), null)
    assert.equal(expired.headers.get('x-routing-recovery'), null)
    assert.deepEqual(await counts(), after)
    await evidence('expired hydrated action', { status: expired.status, before: after, after: await counts() })
  } finally {
    await context.close()
    await ctl('reset')
  }
})

test('plain form headers lack affinity while ordinary POST keeps working', { skip: !hasApp }, async () => {
  await ctl('reset')
  const context = await browser.newContext({ javaScriptEnabled: false })
  context.setDefaultTimeout(10000)
  const rows = []
  await context.route(`${origin}/_routing/ordinary-form`, route => route.fulfill({
    contentType: 'text/html',
    body: '<form action="/api/ordinary" method="POST" enctype="multipart/form-data"><input name="draft"><button>Submit ordinary POST</button></form>',
  }))
  try {
    for (const [retained, active] of [['a', 'b'], ['b', 'a']]) {
      const tab = await open(context, '/action', retained)
      await ctl('activate', active)
      const before = await counts()
      const response = tab.waitForResponse(item => item.request().method() === 'POST')
      await tab.getByRole('button', { name: 'Submit mutation' }).click()
      const action = await response
      const headers = await action.request().allHeaders()
      assert.equal(headers['x-deployment-id'], undefined)
      assert.equal(headers['next-action'], undefined)
      assert.equal(headers.rsc, undefined)
      assert.match(headers['content-type'], /^multipart\/form-data;/)
      assertBackend(action, active)
      assert.equal(action.status(), 409)
      const afterPlain = await counts()
      assert.deepEqual(afterPlain, before)
      const plain = await context.newPage()
      await plain.goto(`${origin}/_routing/ordinary-form`)
      const posted = plain.waitForResponse(item => item.request().method() === 'POST')
      await plain.getByRole('button', { name: 'Submit ordinary POST' }).click()
      const ordinary = await posted
      assert.equal(ordinary.status(), 200)
      assertBackend(ordinary, active)
      const ordinaryHeaders = await ordinary.request().allHeaders()
      const shape = names => ({
        contentType: names['content-type'].split(';')[0], xDeploymentId: names['x-deployment-id'] ?? null,
        nextAction: names['next-action'] ?? null, rsc: names.rsc ?? null, origin: names.origin,
      })
      assert.deepEqual(shape(headers), shape(ordinaryHeaders))
      const afterOrdinary = await expectIncrement(afterPlain, active, 'ordinary')
      rows.push({ retained, active, plainStatus: action.status(), ordinaryStatus: ordinary.status(), requestShape: shape(headers), before, afterPlain, afterOrdinary })
      await plain.close()
      await tab.close()
    }
    await evidence('plain forms and ordinary POST', { rows })
  } finally {
    await context.close()
    await ctl('reset')
  }
})
