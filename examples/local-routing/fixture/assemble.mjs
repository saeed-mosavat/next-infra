import { createHash } from 'node:crypto'
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const [release, profile, phase] = process.argv.slice(2)
if (!['a', 'b', 'c', 'd'].includes(release) || !['app', 'pages', 'hybrid'].includes(profile)) {
  throw new Error('Expected a fixture release a–d and ROUTER_FIXTURE pages, app or hybrid')
}

if (phase === 'prepare') {
  if (profile === 'pages') await rm('app', { recursive: true })
  if (profile === 'app') await rm('pages', { recursive: true })
  if (profile === 'hybrid') {
    await rm('pages/api', { recursive: true })
    await rm('pages/index.tsx')
  }
  await writeFile('release.json', JSON.stringify({ release, profile }))
} else if (phase === 'package') {
  const standalone = '.next/standalone/examples/framework-probes'
  if ((await readFile('.next/BUILD_ID', 'utf8')).trim() !== `build-${release}`) throw new Error('Unexpected Next.js build ID')
  await mkdir('.next/static/routing', { recursive: true })
  await writeFile(`.next/static/routing/${release}.js`, `window.routingChunk = '${release}'\n`)
  await writeFile('.next/static/routing/shared.js', 'window.routingSharedChunk = true\n')
  const assets = {}
  for (const file of (await readdir('.next/static', { recursive: true, withFileTypes: true })).filter(file => file.isFile())) {
    const path = join(file.parentPath, file.name)
    assets[`/_next/static/${path.slice('.next/static/'.length)}`] = createHash('sha256').update(await readFile(path)).digest('hex')
  }
  await mkdir(`${standalone}/public/_routing`, { recursive: true })
  await writeFile(`${standalone}/public/_routing/manifest.json`, JSON.stringify({ build: `build-${release}`, deployment: `deployment-${release}`, assets }))
  await cp('.next/static', `${standalone}/.next/static`, { recursive: true })
} else {
  throw new Error(`Unknown fixture build phase ${phase}`)
}
