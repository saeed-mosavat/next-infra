import { createHash } from 'node:crypto'
import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { connect, createServer } from 'node:net'

const releases = ['a', 'b', 'c', 'd']
const mapPath = '/routing/routes.map'
const proxySocket = '/routing/haproxy.sock'
const controlSocket = '/routing/control.sock'

function positiveSeconds(name, fallback) {
  const seconds = Number(process.env[name] ?? fallback)
  if (!Number.isSafeInteger(seconds) || seconds < 1) throw new Error(`${name} must be a positive whole number`)
  return seconds
}

async function manifests() {
  return new Map(await Promise.all(releases.map(async (release) => {
    const response = await fetch(`http://release-${release}:3000/_routing/manifest.json`, { signal: AbortSignal.timeout(3000) })
    if (!response.ok) throw new Error(`Missing release ${release} asset manifest`)
    const manifest = await response.json()
    if (manifest.build !== `build-${release}` || manifest.deployment !== `deployment-${release}` ||
      !Object.keys(manifest.assets).length || Object.entries(manifest.assets).some(([path, hash]) =>
        !/^\/_next\/static\/[A-Za-z0-9_./\[\]-]+$/.test(path) || path.split('/').includes('..') || !/^[0-9a-f]{64}$/.test(hash))) {
      throw new Error(`Invalid asset manifest for ${release}`)
    }
    return [release, manifest]
  })))
}

function request(socketPath, command) {
  return new Promise((resolve, reject) => {
    const socket = connect(socketPath)
    let output = ''
    socket.setEncoding('utf8')
    socket.setTimeout(5000, () => socket.destroy(new Error(`Timed out contacting ${socketPath}`)))
    socket.once('error', reject)
    socket.once('connect', () => socket.end(`${command}\n`))
    socket.on('data', chunk => { output += chunk })
    socket.once('end', () => resolve(output.trim()))
  })
}

function readHistory(content) {
  const end = content.indexOf('\n')
  const hash = createHash('sha256').update(content.slice(end + 1)).digest('hex')
  const encoded = /^history (.+)$/m.exec(content)?.[1]
  if (!encoded || content.slice(0, end) !== `revision ${hash}`) throw new Error('Invalid durable routing revision')
  return JSON.parse(Buffer.from(encoded, 'base64url'))
}

function fresh() {
  return { active: 'a', prior: [], lastExited: {} }
}

function activate(history, release, now, retention, assetRetention) {
  if (release === history.active) return history
  return {
    active: release,
    prior: [history.active, ...history.prior.filter(id => id !== release)].slice(0, 2),
    lastExited: { ...history.lastExited, [history.active]: { execution: now + retention, assets: now + assetRetention } },
  }
}

function mapEntries(history, releaseManifests) {
  const entries = new Map([
    ['active', history.active],
    ['history', Buffer.from(JSON.stringify(history)).toString('base64url')],
  ])
  const owners = new Map()
  for (const [release, manifest] of releaseManifests) {
    const exited = history.lastExited[release]
    const active = history.active === release
    entries.set(`build:${manifest.build}`, release)
    entries.set(`deployment:${manifest.deployment}`, release)
    if (active || history.prior.includes(release)) entries.set(`execution-until:${release}`, String(active ? 0 : exited.execution))
    if (!active && !exited) continue
    entries.set(`assets-until:${release}`, String(active ? 0 : exited.assets))
    for (const asset of Object.keys(manifest.assets)) {
      const path = asset.split('/').map(encodeURIComponent).join('/')
      owners.set(path, [...(owners.get(path) ?? []), release])
    }
  }
  for (const [path, candidates] of owners) entries.set(`asset:${path}`, candidates.join(','))
  const content = [...entries].map(([key, value]) => `${key} ${value}\n`).join('')
  return `revision ${createHash('sha256').update(content).digest('hex')}\n${content}`
}

async function persist(content) {
  await writeFile(`${mapPath}.pending`, content, { flush: true })
  await rename(`${mapPath}.pending`, mapPath)
  const directory = await open('/routing')
  try { await directory.sync() } finally { await directory.close() }
}

async function stage(content) {
  const created = await request(proxySocket, `prepare map ${mapPath}`)
  const version = /^New version created: (\d+)$/.exec(created)?.[1]
  if (!version) throw new Error(`Could not prepare routing map: ${created}`)
  for (const entry of content.trimEnd().split('\n')) {
    const result = await request(proxySocket, `add map @${version} ${mapPath} ${entry}`)
    if (result) throw new Error(`Could not stage routing map @${version}: ${result}`)
  }
  return version
}

async function run() {
  await mkdir('/routing', { recursive: true })
  const releaseManifests = await manifests()
  const defaultRetention = positiveSeconds('RETAIN_SECONDS', 3600)
  const defaultAssetRetention = positiveSeconds('ASSET_SECONDS', 604800)
  let content = await readFile(mapPath, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  content = mapEntries(content ? readHistory(content) : fresh(), releaseManifests)
  await persist(content)
  await rm(controlSocket, { force: true })

  // One controller owns mutations. Runtime and durable state can be reconciled
  // after a failure between the atomic rename and the atomic runtime commit.
  let queue = Promise.resolve()
  createServer({ allowHalfOpen: true }, (socket) => {
    let command = ''
    socket.setEncoding('utf8')
    socket.setTimeout(5000, () => socket.destroy())
    socket.on('error', () => {})
    socket.on('data', chunk => {
      command += chunk
      if (command.length > 128) socket.destroy()
    })
    socket.once('end', () => {
      // A rejected command must not prevent the next command from running.
      queue = queue.then(async () => {
        try {
          const [verb, release, retainSeconds, assetSeconds, extra] = command.trim().split(/\s+/)
          const changesRelease = verb === 'activate' || verb === 'interrupt'
          if (changesRelease && !releases.includes(release)) throw new Error('Expected release a, b, c or d')
          if (extra || (!changesRelease && release)) throw new Error(`Unexpected arguments to ${verb}`)
          const history = readHistory(content)
          if (verb === 'status') {
            socket.end(JSON.stringify(history))
            return
          }
          if (!['activate', 'interrupt', 'reset', 'reconcile'].includes(verb)) throw new Error('Unknown command')
          const retention = Number(retainSeconds ?? defaultRetention)
          const assetRetention = Number(assetSeconds ?? defaultAssetRetention)
          if (![retention, assetRetention].every(seconds => Number.isSafeInteger(seconds) && seconds > 0)) {
            throw new Error('Retention windows must be positive whole seconds')
          }
          let next = history
          if (verb === 'reset') next = fresh()
          if (changesRelease) next = activate(history, release, Math.floor(Date.now() / 1000), retention, assetRetention)
          const replacement = mapEntries(next, releaseManifests)
          const version = await stage(replacement)
          if (verb === 'interrupt') {
            socket.end(JSON.stringify({ staged: version, active: history.active }))
            return
          }
          await persist(replacement)
          content = replacement
          const result = await request(proxySocket, `commit map @${version} ${mapPath}`)
          if (result) throw new Error(`Could not commit routing map @${version}: ${result}. Run reconcile.`)
          socket.end(JSON.stringify(next))
        } catch (error) {
          socket.end(JSON.stringify({ error: error.message }))
        }
      })
    })
  }).listen(controlSocket)
}

const [command, ...args] = process.argv.slice(2)
if (command === 'run') {
  await run()
} else {
  const payload = JSON.parse(await request(controlSocket, [command, ...args].join(' ')))
  if (payload.error) throw new Error(payload.error)
  console.log(JSON.stringify(payload))
}
