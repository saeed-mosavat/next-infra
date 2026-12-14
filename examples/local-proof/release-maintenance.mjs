import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { createRequire } from 'node:module'

const require = createRequire(new URL('../framework-probes/package.json', import.meta.url))
const { createClient } = require('redis')
const cache = createClient({ url: 'redis://valkey:6379' })
cache.on('error', (error) => console.error(error))
await cache.connect()

const graceMs = 3000
const map = '/lab/routes.map'
const releases = { a: 'active', b: 'retained' }
const history = []
const jobs = []
let active = 'a'
let pending = Promise.resolve()

function serialize(change) {
  const operation = pending.then(change)
  pending = operation.catch(() => {})
  return operation
}

function haproxy(command) {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: 'gateway', port: 9999 })
    let output = ''
    socket.setEncoding('utf8')
    socket.setTimeout(3000, () => socket.destroy(new Error('HAProxy map command timed out')))
    socket.once('error', reject)
    socket.once('connect', () => socket.end(command + '\n'))
    socket.on('data', (data) => { output += data })
    socket.once('end', () => resolve(output.trim()))
  })
}

async function changeRoute(nextActive, states) {
  const prepared = await haproxy('prepare map ' + map)
  const version = /^New version created: (\d+)$/.exec(prepared)?.[1]
  if (!version) throw new Error('HAProxy map prepare failed: ' + prepared)
  const address = '@' + version + ' ' + map
  const routes = [['active', nextActive], ...Object.keys(states).map((id) =>
    [id, states[id] === 'retired' ? 'retired' : id])]
  for (const [key, value] of routes) {
    const result = await haproxy('add map ' + address + ' ' + key + ' ' + value)
    if (result) throw new Error('HAProxy map update failed: ' + result)
  }
  const committed = await haproxy('commit map ' + address)
  if (committed) throw new Error('HAProxy map commit failed: ' + committed)
  Object.assign(releases, states)
  active = nextActive
}

async function transition(action, release) {
  if (!Object.hasOwn(releases, release)) throw new Error('Unknown fixture release')
  if (action === 'activate' && release !== active) {
    await changeRoute(release, { ...releases, [active]: 'retained', [release]: 'active' })
    history.push({ action, release })
  } else if (action === 'retire' && releases[release] === 'retained') {
    await changeRoute(active, { ...releases, [release]: 'retired' })
    const retiredAt = Date.now()
    const retirement = { action, release, retiredAt, due: retiredAt + graceMs }
    history.push(retirement)
    jobs.push({ retirement, attempts: [] })
  } else {
    throw new Error('Unsupported fixture transition')
  }
}

async function sweep(job) {
  const { retirement, attempts } = job
  const { release } = retirement
  // Compare exact retirement history, so a stale job also skips a release
  // that was reactivated and then retired again during the grace period.
  const current = history.findLast((event) => event.release === release)
  if (current !== retirement) {
    attempts.push({ outcome: 'superseded' })
    return
  }
  const owner = createHash('sha256').update('release-' + release).digest('hex')
  const observedAt = Date.now()
  let removed = 0
  for await (const keys of cache.scanIterator({ MATCH: 'local-proof:entry:*:' + owner + ':*', COUNT: 100 })) {
    if (keys.length) removed += await cache.unlink(keys)
  }
  attempts.push({ outcome: 'swept', observedAt, removed })
}

async function automaticSweep() {
  const now = Date.now()
  for (const job of jobs) {
    if (job.attempts.length === 0 && job.retirement.due <= now) await sweep(job)
  }
}

const timer = setInterval(() => {
  serialize(automaticSweep).catch((error) => console.error(error))
}, 200)
timer.unref()

createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://maintenance')
    const result = await serialize(async () => {
      if (request.method === 'POST' && url.pathname === '/transition') {
        await transition(url.searchParams.get('action'), url.searchParams.get('release'))
      } else if (request.method === 'POST' && url.pathname === '/retry') {
        const job = jobs.at(-1)
        if (!job?.attempts.length) throw new Error('No completed cleanup to retry')
        await sweep(job)
      } else if (request.method !== 'GET' || url.pathname !== '/status') {
        throw new Error('Unknown fixture command')
      }
      return { graceMs, active, releases, history, jobs }
    })
    response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result))
  } catch (error) {
    response.writeHead(409, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: error.message }))
  }
}).listen(9001, '0.0.0.0')
