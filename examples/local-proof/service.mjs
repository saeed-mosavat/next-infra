import { fixtureOrigin, gate } from '../framework-probes/probe/lab.mjs'

const destinationHost = process.env.VALKEY_HOST ?? 'valkey'
const relays = Object.fromEntries(await Promise.all(['a', 'b', 'c'].map(async (name, index) => [name,
  await gate(6379, { destinationHost, host: '0.0.0.0', port: 6381 + index }),
])))
const holds = new Map()
const blockedCommands = new Map()
const writeCommand = ({ name, key }) => name === 'EVAL' && key?.includes("redis.call('HSET', KEYS[1], 'epoch'")
const lookupCommand = ({ name, key }) => name === 'EVAL' && key?.includes("redis.call('HSTRLEN', KEYS[1], 'body')")
const invalidateCommand = ({ name, key }) => name === 'EVAL' && key?.includes("redis.call('SET', KEYS[1], generation, 'EX', 300)")
const origin = await fixtureOrigin({ host: '0.0.0.0', port: 9000, control(request, response, url, fixture) {
  if (!url.pathname.startsWith('/control/')) return false
  const operation = url.pathname.slice('/control/'.length)
  const slug = url.searchParams.get('slug')
  const send = (status, data) => response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data))
  if (operation === 'status' && request.method === 'GET') {
    send(200, { ready: true })
  } else if (operation === 'calls' && request.method === 'GET') {
    send(200, { count: fixture.calls(url.searchParams.get('family'), slug) })
  } else if (operation === 'gate' && request.method === 'POST') {
    const replica = url.searchParams.get('replica')
    const relay = Object.hasOwn(relays, replica) ? relays[replica] : undefined
    const action = url.searchParams.get('action')
    if (!relay) { send(400, { error: 'invalid replica' }); return true }
    switch (action) {
      case 'disconnect': relay.disconnect(); break
      case 'restore': relay.restore(); break
      case 'lose-invalidation-reply': relay.loseReply(invalidateCommand); break
      case 'pause-lookup':
      case 'pause-write':
        if (blockedCommands.has(replica)) { send(409, { error: 'already paused' }); return true }
        blockedCommands.set(replica, relay.pause(action === 'pause-write' ? writeCommand : lookupCommand))
        break
      case 'command-reached':
        if (!blockedCommands.has(replica)) { send(409, { error: 'expected paused command' }); return true }
        blockedCommands.get(replica).reached().then(() => send(200, { action }), () => send(408, { error: 'no blocked command' }))
        return true
      case 'resume-command':
        blockedCommands.get(replica)?.release()
        blockedCommands.delete(replica)
        break
      default: send(400, { error: 'invalid relay control' }); return true
    }
    send(200, { action })
  } else if (request.method === 'POST' && /^[a-z0-9-]{1,100}$/.test(slug ?? '')) {
    if (operation === 'edit') {
      const revision = Number(url.searchParams.get('revision') ?? '80')
      if (!Number.isSafeInteger(revision) || revision < 1) { send(400, { error: 'invalid revision' }); return true }
      fixture.edit(slug, revision)
    } else if (operation === 'hold' && !holds.has(slug)) holds.set(slug, fixture.pause(slug))
    else if (operation === 'release' && holds.has(slug)) {
      holds.get(slug)(url.searchParams.get('error') === 'true')
      holds.delete(slug)
    } else { send(409, { error: 'invalid origin control' }); return true }
    send(200, { operation })
  } else send(404, { error: 'unknown origin control' })
  return true
} })
origin.ready()

async function stop() {
  await Promise.all([origin.stop(), ...Object.values(relays).map((relay) => relay.stop())])
}
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
