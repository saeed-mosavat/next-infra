import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { connect, createServer as tcpServer } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'
import { createClient } from 'redis'
import sharp from 'sharp'

export async function until(fn, description, ms = 5000) {
  const deadline = performance.now() + ms
  do {
    const result = await fn()
    if (result) return result
    await sleep(25)
  } while (performance.now() < deadline)
  throw new Error(`Timed out waiting for ${description}`)
}

export async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  return server.address().port
}

export function destroyServer(server, sockets) {
  sockets?.forEach((socket) => socket.destroy())
  server.closeAllConnections?.()
  return new Promise((resolve) => server.close(resolve))
}

export async function vacantPort() {
  const server = tcpServer()
  const port = await listen(server)
  await destroyServer(server)
  return port
}

export function processLog(command, args, options) {
  const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] })
  const events = []
  let output = ''
  let error
  child.on('error', (failure) => { error = failure })
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8')
    let fragment = ''
    stream.on('data', (data) => {
      output += data
      fragment += data
      for (let end; (end = fragment.indexOf('\n')) >= 0;) {
        const line = fragment.slice(0, end)
        fragment = fragment.slice(end + 1)
        if (line.startsWith('PROBE ')) events.push(JSON.parse(line.slice(6)))
      }
    })
  }
  const done = new Promise((resolve) => child.once('close', resolve))
  return {
    done,
    events,
    get output() { return output },
    check() {
      if (error || child.exitCode !== null || child.signalCode !== null) {
        throw new Error(`${command} exited: ${error ?? child.exitCode ?? child.signalCode}\n${output}`)
      }
    },
    async stop() {
      child.kill()
      const timer = setTimeout(() => child.kill('SIGKILL'), 2000).unref()
      await done
      clearTimeout(timer)
    },
  }
}

export function barrier() {
  let release
  const promise = new Promise((resolve) => { release = resolve })
  return { promise, release }
}

export async function fixtureOrigin() {
  const image = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#923145' } })
    .png().toBuffer()
  const events = []
  const revisions = new Map()
  const holds = new Map()
  let phase = 'build'
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost')
    const family = url.pathname === '/image' ? 'image' : url.searchParams.get('family')
    const slug = url.searchParams.get('slug') ?? 'image'
    const revision = revisions.get(slug) ?? 100
    const count = events.filter((entry) => entry.phase === phase && entry.family === family && entry.slug === slug).length + 1
    events.push({ phase, family, slug, revision, count })
    const hold = holds.get(slug)
    if (hold) {
      holds.delete(slug)
      await hold.promise
      if (hold.error) {
        response.writeHead(500).end()
        return
      }
    }
    if (family === 'image') {
      response.writeHead(200, { 'Content-Type': 'image/png' }).end(image)
    } else {
      response.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ revision, count }))
    }
  })
  const port = await listen(server)
  return {
    url: `http://127.0.0.1:${port}`,
    events,
    ready() { phase = 'runtime' },
    calls(family, slug) {
      return events.filter((entry) => entry.phase === 'runtime' && entry.family === family && entry.slug === slug).length
    },
    edit(slug) { revisions.set(slug, 80) },
    pause(slug) {
      const hold = barrier()
      holds.set(slug, hold)
      return (error = false) => { hold.error = error; hold.release() }
    },
    async stop() {
      for (const hold of holds.values()) hold.release()
      await destroyServer(server)
    },
  }
}

export async function valkey(binary, cwd) {
  const port = await vacantPort()
  const server = processLog(binary, ['--bind', '127.0.0.1', '--port', String(port),
    '--save', '', '--appendonly', 'no', '--dir', cwd], { cwd })
  const client = createClient({ url: `redis://127.0.0.1:${port}` })
  client.on('error', () => {})
  try {
    await until(() => {
      server.check()
      return server.output.includes('Ready to accept connections')
    }, 'Valkey readiness')
    await client.connect()
    const info = await client.info('server')
    return {
      port, client,
      version: /valkey_version:([^\r\n]+)/.exec(info)?.[1],
      async stop() { client.destroy(); await server.stop() },
    }
  } catch (error) {
    await server.stop()
    throw error
  }
}

// RESP client command frames are arrays of bulk strings. Keep the bytes intact
// and hold a whole frame when a test needs an exact interleaving.
function readCommand(buffer) {
  if (buffer[0] !== 42) throw new Error('Expected RESP command array')
  let end = buffer.indexOf('\r\n')
  if (end < 0) return
  const length = Number(buffer.toString('ascii', 1, end))
  let offset = end + 2
  const fields = []
  for (let i = 0; i < length; i++) {
    end = buffer.indexOf('\r\n', offset)
    if (end < 0) return
    const size = Number(buffer.toString('ascii', offset + 1, end))
    offset = end + 2
    if (buffer.length < offset + size + 2) return
    fields.push(buffer.subarray(offset, offset + size))
    offset += size + 2
  }
  return { length: offset, name: fields[0].toString().toUpperCase(), key: fields[1]?.toString() }
}

export async function gate(destination) {
  let dropped = false
  let pausedCommand
  const sockets = new Set()
  const server = tcpServer((front) => {
    if (dropped) { front.destroy(); return }
    const back = connect(destination, '127.0.0.1')
    sockets.add(front)
    front.on('error', () => back.destroy())
    back.on('error', () => front.destroy())
    front.on('close', () => { sockets.delete(front); back.destroy() })
    back.on('close', () => front.destroy())
    back.pipe(front)

    let buffer = Buffer.alloc(0)
    front.on('data', async (data) => {
      front.pause()
      buffer = Buffer.concat([buffer, data])
      while (buffer.length) {
        const frame = readCommand(buffer)
        if (!frame) break
        const bytes = buffer.subarray(0, frame.length)
        buffer = buffer.subarray(frame.length)
        if (pausedCommand?.test(frame)) {
          pausedCommand.reached = true
          await pausedCommand.promise
        }
        if (!back.destroyed) back.write(bytes)
      }
      front.resume()
    })
  })
  const port = await listen(server)
  return {
    url: `redis://127.0.0.1:${port}`,
    disconnect() { dropped = true; sockets.forEach((socket) => socket.destroy()) },
    restore() { dropped = false },
    pause(test) {
      const hold = { ...barrier(), test, reached: false }
      pausedCommand = hold
      return {
        reached: () => until(() => hold.reached, 'Valkey command barrier'),
        release: () => { pausedCommand = undefined; hold.release() },
      }
    },
    stop() {
      pausedCommand?.release()
      return destroyServer(server, sockets)
    },
  }
}
