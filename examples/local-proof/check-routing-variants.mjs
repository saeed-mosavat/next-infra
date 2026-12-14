import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { startHostLab } from './host.mjs'
import { published } from './workload.mjs'

async function checkBrowser(replica, slug, markers) {
  const load = createRequire(new URL('../local-routing/browser/package.json', import.meta.url))
  const { chromium } = load('playwright-core')
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined })
  try {
    const report = {}
    for (const [family, startPath, destinationPath] of [
      ['pages', `/proof/local-proof-nav/${slug}`, `/proof/pages-isr/${slug}`],
      ['app', `/proof/local-proof-app-nav/${slug}`, `/proof/app-isr/${slug}`],
    ]) {
      const page = await browser.newPage()
      const start = replica.url + startPath
      const prefetch = page.waitForResponse((response) => {
        const path = new URL(response.url()).pathname
        return family === 'pages'
          ? path === `/proof/_next/data/release-a/en/pages-isr/${slug}.json`
          : path === destinationPath && response.request().headers().rsc === '1'
      }, { timeout: 10_000 })
      const [, response] = await Promise.all([page.goto(start), prefetch])
      assert.equal(response.status(), 200)
      if (family === 'pages') assert.equal((await response.json()).pageProps.marker, markers.pages)

      await page.getByRole('link').click()
      await page.waitForURL(replica.url + destinationPath)
      await page.locator(`[data-marker="${markers[family]}"]`).waitFor()
      await page.goBack()
      await page.waitForURL(start)
      await page.getByRole('link').waitFor()
      report[family] = { prefetch: response.status(), mediaType: response.headers()['content-type'],
        renderedCachedMarker: true, historyReturnedToLink: true }
      await page.close()
    }
    return report
  } finally { await browser.close() }
}

if (process.version !== 'v26.15.0') throw new Error('Use Node.js 26.15.0 for comparable evidence')
const { a, b, origin, backend, pins, stop } = await startHostLab({ routingVariants: true })
try {
  if (pins.valkey !== '9.2.2') throw new Error('Use Valkey 9.2.2 for comparable evidence')
  const slug = 'routing-' + randomUUID()
  const locales = []
  for (const [locale, prefix] of [['en', ''], ['sv', '/sv']]) {
    const path = `/proof${prefix}/pages-isr/${slug}`
    const existing = await backend.entries('PAGES')
    const first = await a.request(path)
    assert.equal(first.status, 200)
    await published(backend, 'PAGES', existing)
    const html = await b.request(`/proof${prefix}/rewritten-pages/${slug}`)
    const data = await b.request(`/proof/_next/data/release-a/${locale}/pages-isr/${slug}.json`)
    assert.equal(html.status, 200)
    assert.equal(data.status, 200)
    assert.ok(first.marker)
    assert.equal(html.marker, first.marker)
    assert.equal(data.marker, first.marker)

    const redirect = await b.request(`/proof${prefix}/redirected-pages/${slug}`)
    assert.equal(redirect.status, 307)
    assert.equal(redirect.location, path)
    locales.push({ locale, html, data, redirect })
  }
  assert.notEqual(locales[0].html.marker, locales[1].html.marker, 'localized Pages use separate cache entries')
  assert.equal(origin.calls('pages', slug), 2)

  const existing = await backend.entries('APP_PAGE')
  const appPath = `/proof/app-isr/${slug}`
  const appFirst = await a.request(appPath)
  assert.equal(appFirst.status, 200)
  await published(backend, 'APP_PAGE', existing)
  const appPeer = await b.request(appPath)
  assert.equal(appPeer.status, 200)
  assert.ok(appFirst.marker)
  assert.equal(appPeer.marker, appFirst.marker)
  assert.equal(origin.calls('app', slug), 1)

  const notFound = await b.request(`/proof/absent-${slug}`)
  const renderError = await b.request('/proof/local-proof-render-error')
  assert.equal(notFound.status, 404)
  assert.equal(renderError.status, 500)
  assert.equal((await a.request(appPath)).marker, appFirst.marker)
  assert.equal(origin.calls('app', slug), 1)
  const browser = process.argv.includes('--browser')
    ? await checkBrowser(b, slug, { pages: locales[0].html.marker, app: appFirst.marker })
    : undefined
  assert.equal(origin.calls('pages', slug), 2)
  assert.equal(origin.calls('app', slug), 1)
  console.log(JSON.stringify({ pins, basePath: '/proof', locales, appPeer, notFound, renderError, browser }, null, 2))
} finally { await stop() }
