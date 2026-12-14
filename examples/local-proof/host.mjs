import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build, project } from './build.mjs'
import { httpReplica } from './http.mjs'
import { observeValkey } from './backend.mjs'
import { fixtureOrigin, gate, processLog, until, vacantPort, valkey } from '../framework-probes/probe/lab.mjs'

const workspace = 'examples/framework-probes'

export async function startHostLab({ candidate = 'local-proof', images = false, routingVariants = false, namespace = 'local-proof' } = {}) {
  const work = await mkdtemp(join(tmpdir(), 'next-infra-local-proof-'))
  const cleanups = []
  const track = (item) => { cleanups.push(item.stop); return item }
  const stop = async () => {
    try { await Promise.allSettled(cleanups.reverse().map((cleanup) => cleanup())) }
    finally { await rm(work, { recursive: true, force: true }) }
  }
  try {
    const origin = track(await fixtureOrigin())
    const primary = candidate === 'native' ? undefined : track(await valkey(process.env.VALKEY_SERVER ?? 'valkey-server', work))
    const backend = primary && observeValkey(primary.client, namespace)
    const dist = '.next'
    const env = {
      PATH: process.env.PATH, CI: '1', NEXT_TELEMETRY_DISABLED: '1', PROBE_ORIGIN: origin.url,
      PROBE_LOCAL_PROOF: '1', PROBE_CANDIDATE: candidate, PROBE_RELEASE: 'release-a',
      PROBE_ROUTING_VARIANTS: routingVariants ? '1' : '0',
      PROBE_IMAGES: images ? '1' : '0', PROBE_IMAGE_VARIANTS: '1',
      LOCAL_PROOF_NAMESPACE: namespace,
    }
    const buildStarted = performance.now()
    await build({ origin, env })
    const buildMs = Math.round(performance.now() - buildStarted)
    const artifact = join(work, 'standalone')
    await cp(join(project, dist, 'standalone'), artifact, { recursive: true, verbatimSymlinks: true })
    const assetPath = join(artifact, workspace, dist, 'static')
    await mkdir(assetPath, { recursive: true })
    await cp(join(project, dist, 'static'), assetPath, { recursive: true })
    origin.ready()
    async function replica(id) {
      const started = performance.now()
      const target = await mkdtemp(join(work, `instance-${id}-`))
      await cp(artifact, target, { recursive: true, verbatimSymlinks: true })
      const relay = primary ? track(await gate(primary.port)) : undefined
      const port = await vacantPort()
      const instance = track(processLog(process.execPath, ['server.js'], {
        cwd: join(target, workspace), env: { ...env, PORT: String(port), HOSTNAME: '127.0.0.1', REDIS_URL: relay?.url },
      }))
      const service = httpReplica(id, `http://127.0.0.1:${port}`)
      await until(async () => {
        instance.check()
        const path = routingVariants ? '/proof/api/probe-ready' : '/api/probe-ready'
        const response = await service.request(path).catch(() => undefined)
        return response?.status === 204
      }, `replica ${id} readiness`, 10_000)
      return { ...service, url: `http://127.0.0.1:${port}`, events: instance.events, relay,
        stop: instance.stop, startMs: Math.round(performance.now() - started) }
    }
    const [a, b] = await Promise.all([replica('A'), replica('B')])
    return { candidate, a, b, origin, backend, replica, stop, buildMs,
      pins: { node: process.version, valkey: primary?.version }, topology: 'standalone-loopback' }
  } catch (error) {
    await stop()
    throw error
  }
}
