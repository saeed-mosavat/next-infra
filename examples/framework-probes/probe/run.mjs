import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { fixtureOrigin, gate, processLog, until, vacantPort, valkey } from './lab.mjs'
import { compare, releases } from './scenarios.mjs'

const project = fileURLToPath(new URL('../', import.meta.url))
const workspace = 'examples/framework-probes'
const candidates = ['native', 'official', 'forte', 'experimental']
const suites = ['pages', 'singular', 'plural', 'images', 'releases']

async function build(work, name, env) {
  const dist = join(project, '.next')
  const target = join(work, name)
  await mkdir(target)
  const builder = processLog(process.execPath, [join(project, 'node_modules/next/dist/bin/next'), 'build'], {
    cwd: project, env,
  })
  const code = await builder.done
  if (code !== 0) throw new Error(builder.output)
  await cp(join(dist, 'standalone'), target, { recursive: true, verbatimSymlinks: true })
  await cp(join(dist, 'static'), join(target, workspace, '.next/static'), { recursive: true })
  return { target, events: builder.events }
}

async function start(output, replica, env) {
  const port = await vacantPort()
  const url = `http://127.0.0.1:${port}`
  const server = processLog(process.execPath, ['server.js'], {
    cwd: output, env: { ...env, PORT: String(port), HOSTNAME: '127.0.0.1' },
  })
  async function request(path, options = {}) {
    const started = performance.now()
    const dispatchedAt = Date.now()
    const { headers, capture, sameOrigin, ...rest } = options
    if (!path.startsWith('/') || path.startsWith('//')) throw new Error('Expected a local replica path')
    const response = await fetch(url + path, {
      ...rest, redirect: 'manual',
      headers: { ...headers, ...(sameOrigin && { Origin: url }), Connection: 'close' },
      signal: AbortSignal.timeout(2200),
    })
    const bytes = Buffer.from(await response.arrayBuffer())
    const body = bytes.toString()
    const attr = (name) => new RegExp(`data-${name}="([^"]+)"`).exec(body)?.[1]
    let json
    if (response.headers.get('content-type')?.includes('application/json')) json = JSON.parse(body)
    const value = json?.pageProps ?? json
    return {
      replica, path, status: response.status, ms: Math.round(performance.now() - started),
      dispatchedAt, completedAt: Date.now(),
      hole: attr('hole'),
      marker: value?.marker ?? attr('marker'),
      revision: value?.revision ?? (Number(attr('revision')) || undefined),
      count: value?.count ?? (Number(attr('count')) || undefined),
      dispatched: json?.dispatched, completed: json?.completed,
      cache: response.headers.get('x-nextjs-cache'),
      type: response.headers.get('content-type'),
      etag: response.headers.get('etag'),
      location: response.headers.get('location'),
      deployment: response.headers.get('x-nextjs-deployment-id'),
      headers,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      ...(capture ? { body } : {}),
    }
  }

  try {
    await until(async () => {
      server.check()
      let response
      try { response = await request('/api/probe-ready') } catch { return false }
      if (response.status !== 204) throw new Error(`Replica ${replica} failed readiness:\n${server.output}`)
      return true
    }, `replica ${replica}`, 10_000)
  } catch (error) {
    await server.stop()
    throw error
  }
  return { replica, events: server.events, request, stop: server.stop }
}

export async function runComparison({
  candidate, suite, binary = process.env.VALKEY_SERVER ?? 'valkey-server', progress = () => {},
}) {
  if (!candidates.includes(candidate) || !suites.includes(suite)) throw new Error('Unknown candidate or suite')
  if (process.version !== 'v26.15.0') throw new Error('Use Node.js 26.15.0 for comparable evidence')
  if (suite === 'plural' && !['native', 'official'].includes(candidate)) {
    return { candidate, suite, status: 'unsupported', reason: 'No plural handler in this integration' }
  }
  const source = { cwd: project, encoding: 'utf8' }
  const revision = execFileSync('git', ['rev-parse', 'HEAD'], source).trim()
  const modified = execFileSync('git', ['status', '--porcelain', '--', '.', '../../pnpm-lock.yaml'], source).trim() !== ''
  const report = { candidate, suite, namespace: randomUUID(), revision, modified,
    runtime: process.version, topology: process.platform }
  const work = await mkdtemp(join(tmpdir(), 'next-infra-probes-'))
  const cleanup = []
  const attach = (item) => { cleanup.push(item.stop); return item }
  try {
    const origin = attach(await fixtureOrigin())
    const backend = candidate === 'native' ? undefined : attach(await valkey(binary, work))
    if (backend) {
      report.valkey = backend.version
      if (backend.version !== '9.2.2') throw new Error('Use Valkey 9.2.2 for comparable evidence')
    }
    const env = {
      PATH: process.env.PATH, CI: '1', NEXT_TELEMETRY_DISABLED: '1',
      PROBE_ORIGIN: origin.url, PROBE_CANDIDATE: candidate,
      PROBE_PLURAL: suite === 'plural' ? '1' : '0',
      PROBE_IMAGES: suite === 'images' ? '1' : '0',
      PROBE_RELEASE: 'release-a',
    }
    progress(`${candidate} ${suite}: build release A`)
    const first = await build(work, 'a', env)
    const nextEnv = { ...env, PROBE_RELEASE: 'release-b' }
    let second
    if (suite === 'releases') {
      progress(`${candidate} ${suite}: build release B`)
      second = await build(work, 'b', nextEnv)
    }

    origin.ready()
    const logs = {}
    async function replica(id, settings = {}) {
      const relay = backend ? attach(await gate(backend.port)) : undefined
      const next = settings.second === true
      const copy = join(work, 'replica-' + id)
      await cp((next ? second : first).target, copy, { recursive: true, verbatimSymlinks: true })
      const server = attach(await start(join(copy, workspace), id, {
        ...(next ? nextEnv : env),
        REDIS_URL: relay?.url,
        ...settings.env,
      }))
      logs[id] = server.events
      return {
        ...server, relay,
        mutationMethod: candidate === 'native' ? undefined : suite === 'plural' ? 'updateTags' : 'revalidateTag',
      }
    }
    const a = await replica('A')
    const b = await replica('B', { second: suite === 'releases' })
    progress(`${candidate} ${suite}: request probes`)
    const context = { a, b, replica, origin, backend, candidate, suite }
    const data = suite === 'releases' ? await releases(context) : await compare(context)
    const metrics = backend ? await backend.client.info('memory') : undefined
    return {
      ...report, ...data, origin: origin.events,
      backendUsedBytes: metrics ? Number(/used_memory:(\d+)/.exec(metrics)?.[1]) : undefined,
      build: { A: first.events, B: second?.events }, handlers: logs,
    }
  } finally {
    for (const stop of cleanup.reverse()) await stop()
    await rm(work, { recursive: true, force: true })
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    candidate: { type: 'string', default: 'all' },
    suite: { type: 'string', default: 'singular' },
    out: { type: 'string', default: 'evidence' },
    'require-c06': { type: 'boolean' },
  } })
  if (values['require-c06'] && values.suite !== 'plural') throw new Error('--require-c06 requires --suite plural')
  const selected = values.candidate === 'all' ? candidates : [values.candidate]
  const found = resolve(values.out)
  await mkdir(found, { recursive: true })
  for (const candidate of selected) {
    const name = `${candidate}-${values.suite}`
    const report = await runComparison({ candidate, suite: values.suite, progress: console.error })
    const path = join(found, name + '.json')
    await writeFile(path, JSON.stringify(report, null, 2) + '\n')
    console.log(path)
    if (values['require-c06'] && report.c06?.productionSupport !== 'eligible') {
      console.error(`${candidate}: C06 production support is blocked`)
      process.exitCode = 1
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main()
}
