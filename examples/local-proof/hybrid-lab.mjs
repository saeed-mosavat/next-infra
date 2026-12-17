import { execFileSync, fork } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createServer, request } from 'node:http'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { barrier, destroyServer, listen, until } from '../framework-probes/probe/lab.mjs'

const require = createRequire(new URL('../framework-probes/package.json', import.meta.url))
export const s3 = require('@aws-sdk/client-s3')
const { createClient } = require('redis')
const garageImage = 'dxflrs/garage:v2.6.0@sha256:4b5a318fc9fe2fbec5d3af590eeafe05d83492e6411266fa0b9e215c20264013'
const backendImages = {
  valkey: 'valkey/valkey:9.2.2-alpine@sha256:ae04a5023e8dcdcf6aee74542ca38e1e55769bad888e7b2fb99c232b6a63b21a',
  redis: 'redis:8.6.3-alpine@sha256:d146f83b1e0f02fc27c26a50cee39338c736674c5959db84363e6ae3cd9e02d2',
}

function docker(...args) {
  return execFileSync('docker', args, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' }).trim()
}

function container(test, port, ...args) {
  const id = docker('run', '-d', '--publish', `127.0.0.1::${port}`, ...args)
  test.after(() => docker('rm', '--force', id))
  return { id, address: docker('port', id, `${port}/tcp`) }
}

export async function garage(test, work, name) {
  const directory = join(work, name)
  await mkdir(directory)
  const config = join(directory, 'garage.toml')
  await writeFile(config, `metadata_dir = "/var/lib/garage/meta"
data_dir = "/var/lib/garage/data"
replication_factor = 1
rpc_bind_addr = "[::]:3901"
rpc_public_addr = "127.0.0.1:3901"
rpc_secret = "${randomBytes(32).toString('hex')}"
[s3_api]
s3_region = "garage"
api_bind_addr = "[::]:3900"
`, { mode: 0o600 })
  const { address, id } = container(test, 3900, '--mount', `type=bind,source=${config},destination=/etc/garage.toml,readonly`,
    garageImage, '/garage', 'server', '--single-node')
  const endpoint = `http://${address}`
  const admin = (...args) => docker('exec', id, '/garage', ...args)
  await until(async () => {
    try { return (await fetch(endpoint, { signal: AbortSignal.timeout(250) })).status >= 200 } catch { return false }
  }, 'Garage readiness', 8000)
  return async (bucket) => {
    admin('bucket', 'create', bucket)
    const created = admin('key', 'create', bucket)
    const accessKeyId = /\bGK[0-9a-f]{24}\b/.exec(created)?.[0]
    const secretAccessKey = /\b[0-9a-f]{64}\b/.exec(created)?.[0]
    if (!accessKeyId || !secretAccessKey) throw new Error('Garage credentials were not returned in the expected format')
    admin('bucket', 'allow', '--read', '--write', bucket, '--key', accessKeyId)
    const client = new s3.S3Client({
      endpoint, region: 'garage', forcePathStyle: true, credentials: { accessKeyId, secretAccessKey },
      requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
    })
    test.after(() => client.destroy())
    return {
      client, bucket, env: {
        LOCAL_PROOF_S3_URL: endpoint, LOCAL_PROOF_S3_BUCKET: bucket,
        LOCAL_PROOF_S3_ACCESS_KEY_ID: accessKeyId, LOCAL_PROOF_S3_SECRET_ACCESS_KEY: secretAccessKey,
      },
    }
  }
}

export async function backend(test, kind) {
  const binary = kind === 'redis' ? 'redis-server' : 'valkey-server'
  const { address } = container(test, 6379, backendImages[kind], binary, '--save', '', '--appendonly', 'no')
  const url = `redis://${address}`
  const client = createClient({ url, socket: { connectTimeout: 500 } })
  client.on('error', () => {})
  test.after(() => client.destroy())
  await client.connect()
  const info = await client.info('server')
  return { client, url, version: new RegExp(`${kind}_version:([^\\r\\n]+)`).exec(info)?.[1] }
}

export async function replica(test, env) {
  const worker = fork(new URL('./hybrid-worker.mjs', import.meta.url), {
    env: { PATH: process.env.PATH, ...env }, serialization: 'advanced', stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  })
  const exited = once(worker, 'exit')
  async function receive() {
    return Promise.race([
      once(worker, 'message').then(([message]) => message),
      exited.then(([code, signal]) => { throw new Error(`Fixture worker exited (${code ?? signal})`) }),
    ])
  }
  test.after(async () => { worker.kill(); await exited })
  if (await receive() !== 'ready') throw new Error('Hybrid handler child failed to initialize')
  return async (method, ...args) => {
    const reply = receive()
    worker.send({ method, args })
    const response = await reply
    if (response.error) throw new Error(response.error)
    return response.value
  }
}

export async function objectRelay(test, endpoint) {
  const target = new URL(endpoint)
  let pending
  let offline = false
  let calls = 0
  const server = createServer(async (incoming, outgoing) => {
    calls++
    if (offline) { incoming.destroy(); return }
    const hold = pending?.method === incoming.method ? pending : undefined
    if (hold) {
      pending = undefined
      hold.reached.release()
      const fault = await hold.resume.promise
      if (fault) { incoming.destroy(); return }
      if (incoming.destroyed) return
    }
    const upstream = request(new URL(incoming.url, target), {
      method: incoming.method, headers: incoming.headers,
    }, (response) => {
      outgoing.writeHead(response.statusCode, response.headers)
      response.pipe(outgoing)
    })
    outgoing.on('close', () => upstream.destroy())
    upstream.on('error', () => outgoing.destroy())
    incoming.pipe(upstream)
  })
  const port = await listen(server)
  test.after(() => destroyServer(server))
  return {
    url: `http://127.0.0.1:${port}`,
    calls: () => calls,
    disconnect() { offline = true },
    restore() { offline = false },
    hold(method) {
      if (pending) throw new Error('Already waiting for an object request')
      const reached = barrier()
      const resume = barrier()
      pending = { method, reached, resume }
      test.after(() => resume.release(true))
      return {
        reached: () => Promise.race([reached.promise, new Promise((_, reject) => {
          setTimeout(() => reject(new Error('Object relay did not receive request')), 3000).unref()
        })]),
        resume: resume.release,
      }
    },
  }
}

export async function proofGateway(test, work, ports) {
  const config = await readFile(new URL('./haproxy.cfg', import.meta.url), 'utf8')
  const path = join(work, 'haproxy.cfg')
  await writeFile(path, config.replaceAll(/server (a|b|native) (?:a|b|native):3000/g,
    (_, name) => `server ${name} host.docker.internal:${ports[name]}`))
  const { address } = container(test, 8080, '--add-host', 'host.docker.internal:host-gateway',
    '--mount', `type=bind,source=${path},destination=/usr/local/etc/haproxy/haproxy.cfg,readonly`,
    'haproxy:3.2.14-alpine@sha256:97157230e52aedafff46acf38bc4eee4da1e56d563c4963d51943b2f854fb24c')
  return `http://${address}`
}
