import { spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, rmdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { CliError } from './errors.mjs'

const valkey = 'valkey/valkey:9.2.2-alpine@sha256:ae04a5023e8dcdcf6aee74542ca38e1e55769bad888e7b2fb99c232b6a63b21a'
const managedLabel = 'io.next-infra.local'
const planLabel = 'io.next-infra.fingerprint'
const releaseLabel = 'io.next-infra.release'

function unavailable(message) {
  return new CliError('PREREQUISITE_UNAVAILABLE', 4, message)
}

function refused(code, message) {
  return new CliError(code, 5, message)
}

function docker(args, { endpoint, env = process.env, ...options } = {}) {
  if (endpoint) {
    env = { ...env }
    delete env.DOCKER_CONTEXT
    delete env.DOCKER_HOST
    args = ['--host', endpoint, ...args]
  }
  return spawnSync('docker', args, { encoding: 'utf8', timeout: 15_000, maxBuffer: 1024 * 1024, env, ...options })
}

function required(args, message, options) {
  const result = docker(args, options)
  if (result.status !== 0) throw unavailable(message)
  return result.stdout.trim()
}

function ordered(value) {
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, ordered(value[key])]))
}

function fingerprint(settings) {
  return createHash('sha256').update(JSON.stringify(ordered(settings))).digest('hex')
}

function projectName(configuration, environment) {
  // The separator cannot occur inside either validated identifier.
  return `next-infra_${configuration.app}_${environment}`
}

function observed(project, endpoint, valkeyImageId) {
  const ids = required(['container', 'ls', '-a', '--quiet', '--filter', `label=com.docker.compose.project=${project}`],
    'Docker Engine is unavailable or the current identity cannot inspect containers', { endpoint })
  let app = null
  let cache = null
  for (const id of ids.split('\n').filter(Boolean)) {
    const raw = required(['container', 'inspect', '--format', '{{json .Config.Labels}}\t{{json .State.Status}}\t{{json .State.Health}}\t{{.Image}}', id],
      'Compose state changed while inspecting the target; retry', { endpoint })
    const [labels, state, health, imageId] = raw.split('\t')
    const metadata = JSON.parse(labels)
    if (metadata[managedLabel] !== project || !['app', 'valkey'].includes(metadata['com.docker.compose.service'])) {
      throw refused('PROJECT_OWNERSHIP_CONFLICT', 'The Compose project contains resources with unknown ownership')
    }
    if (metadata['com.docker.compose.service'] === 'valkey') {
      if (cache) throw refused('PROJECT_OWNERSHIP_CONFLICT', 'The Compose project has more than one Valkey container')
      if (valkeyImageId && valkeyImageId !== imageId) {
        throw refused('VALKEY_IMAGE_MISMATCH', 'The local project uses a different Valkey image and requires a separate infrastructure upgrade')
      }
      cache = { revision: id, state: JSON.parse(state), health: JSON.parse(health)?.Status ?? 'unavailable', imageId }
      continue
    }
    if (app) throw refused('PROJECT_OWNERSHIP_CONFLICT', 'The Compose project has more than one application container')
    app = {
      revision: id,
      fingerprint: metadata[planLabel],
      release: metadata[releaseLabel],
      state: JSON.parse(state),
      health: JSON.parse(health)?.Status ?? 'unavailable',
      imageId,
    }
  }
  return { app, cache }
}

function localContext() {
  const name = required(['context', 'show'], 'The Docker context is unavailable')
  const hostOverride = process.env.DOCKER_CONTEXT ? undefined : process.env.DOCKER_HOST
  const endpoint = hostOverride || required(
    ['context', 'inspect', '--format', '{{(index .Endpoints "docker").Host}}', name],
    'The Docker endpoint is unavailable',
  )
  if (!endpoint.startsWith('unix://') && !endpoint.startsWith('npipe://')) {
    throw unavailable('Select a local Docker socket before using the Compose workflow')
  }
  return endpoint
}

function verifyResourceOwnership(project, endpoint) {
  let hasResources = false
  for (const [type, names] of [['volume', ['assets', 'history', 'valkey']], ['network', ['default']]]) {
    const prefix = `${project}_`
    const existing = required([type, 'ls', '--format', '{{.Name}}', '--filter', `name=${prefix}`],
      'The selected Docker identity cannot inspect project resources', { endpoint })
    const expected = new Set(names.map((name) => prefix + name))
    for (const name of existing.split('\n').filter((name) => expected.has(name))) {
      hasResources = true
      const labels = required([type, 'inspect', '--format', '{{json .Labels}}', name],
        'Compose resources changed while inspecting the target; retry', { endpoint })
      if (JSON.parse(labels)?.[managedLabel] !== project) {
        throw refused('PROJECT_OWNERSHIP_CONFLICT', 'The Compose project has a volume or network with unknown ownership')
      }
    }
  }
  return hasResources
}

function prerequisites(configuration, endpoint) {
  required(['compose', 'version'], 'The Docker Compose plugin is required', { endpoint })
  const valkeyImageId = required(['image', 'inspect', '--format', '{{.Id}}', valkey], 'Pull the pinned Valkey image before deploying', { endpoint })
  const imageId = required(['image', 'inspect', '--format', '{{.Id}}', configuration.image],
    'Load or pull the immutable application image before deploying', { endpoint })
  return { imageId, valkeyImageId }
}

export function previewDeployment(configuration, environment, toolkitVersion, endpoint = localContext()) {
  const project = projectName(configuration, environment)
  const { imageId, valkeyImageId } = prerequisites(configuration, endpoint)
  const { app: current, cache } = observed(project, endpoint, valkeyImageId)
  const hasResources = verifyResourceOwnership(project, endpoint)
  const configurationFingerprint = fingerprint({ configuration, environment })
  const imageDigest = configuration.image.slice(configuration.image.lastIndexOf('sha256:'))
  const release = imageDigest.slice('sha256:'.length, 'sha256:'.length + 16)
  const matching = current?.fingerprint === configurationFingerprint && current.imageId === imageId
  return {
    schemaVersion: 1,
    toolkitVersion,
    target: { type: 'compose', app: configuration.app, environment, project },
    configurationFingerprint,
    imageDigest,
    imageId,
    valkeyImageId,
    release,
    configuration,
    expectedStateRevision: current?.revision ?? null,
    expectedCache: cache,
    hasExistingResources: Boolean(current || cache || hasResources),
    proposedChanges: [!current ? 'install' : !matching ? 'blocked-existing-release'
      : current.health === 'healthy' && current.state === 'running' && cache?.health === 'healthy' &&
        cache.state === 'running' ? 'none' : 'resume-incomplete-install'],
    requiredPermissions: ['inspect local Docker resources', 'manage the selected Compose project'],
    capacity: { status: 'unavailable' },
  }
}

function credential(directory, initializing) {
  const path = join(directory, 'valkey-password')
  try {
    const file = lstatSync(path)
    if (!file.isFile() || (file.mode & 0o077) !== 0) throw new Error('insecure credential')
    const password = readFileSync(path, 'utf8')
    if (!/^[a-f0-9]{64}$/.test(password)) throw new Error('invalid credential')
    return password
  } catch (error) {
    if (error.code !== 'ENOENT') throw refused('CREDENTIAL_UNAVAILABLE', 'The managed Valkey credential cannot be read safely')
  }
  if (!initializing) throw refused('CREDENTIAL_UNAVAILABLE', 'Restore the existing project credential before retrying this deployment')
  const created = randomBytes(32).toString('hex')
  try {
    writeFileSync(path, created, { flag: 'wx', mode: 0o600 })
  } catch {
    throw refused('CREDENTIAL_UNAVAILABLE', 'The managed Valkey credential could not be saved')
  }
  return created
}

async function checkPort(port) {
  await new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', () => reject(unavailable('The requested loopback port is unavailable')))
    server.listen(port, '127.0.0.1', () => server.close(resolve))
  })
}

function composeInput(plan, values, password) {
  const { port } = plan.configuration
  const environment = { PORT: '3000', HOSTNAME: '0.0.0.0', NEXT_TELEMETRY_DISABLED: '1' }
  const childEnv = { ...process.env }
  const inputs = { ...values, REDIS_URL: `redis://:${password}@valkey:6379` }
  for (const [index, [name, value]] of Object.entries(inputs).entries()) {
    const inputName = `NEXT_INFRA_INPUT_${index}`
    childEnv[inputName] = value
    environment[name] = '${' + inputName + '}'
  }
  childEnv.NEXT_INFRA_VALKEY_PASSWORD = password
  const tag = { [managedLabel]: plan.target.project }
  return {
    env: childEnv,
    input: JSON.stringify({
      services: {
        app: {
          image: plan.imageId,
          pull_policy: 'never',
          environment,
          labels: { ...tag, [planLabel]: plan.configurationFingerprint, [releaseLabel]: plan.release },
          ports: [`127.0.0.1:${port}:3000`],
          depends_on: { valkey: { condition: 'service_healthy' } },
          healthcheck: {
            test: ['CMD', 'node', '-e', "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"],
            interval: '1s', timeout: '2s', retries: 20,
          },
          volumes: ['assets:/var/lib/next-infra/assets', 'history:/var/lib/next-infra/history'],
        },
        valkey: {
          image: valkey,
          pull_policy: 'never',
          labels: tag,
          environment: { REDISCLI_AUTH: '${NEXT_INFRA_VALKEY_PASSWORD}' },
          command: ['sh', '-ec', 'exec valkey-server --requirepass "$$REDISCLI_AUTH" --appendonly yes --maxmemory 128mb --maxmemory-policy noeviction'],
          healthcheck: { test: ['CMD', 'valkey-cli', 'ping'], interval: '1s', timeout: '2s', retries: 20 },
          volumes: ['valkey:/data'],
        },
      },
      volumes: { assets: { labels: tag }, history: { labels: tag }, valkey: { labels: tag } },
      networks: { default: { labels: tag } },
    }),
  }
}

export async function deploy(settings, environment, toolkitVersion, approve) {
  const { configuration, runtimeEnvironment } = settings
  const context = localContext()
  const plan = previewDeployment(configuration, environment, toolkitVersion, context)
  const backends = Object.values(configuration.storage.roles).map(({ backend }) => backend)
  if (backends.some((backend) => backend === 's3' || backend === 'hybrid')) {
    throw refused('BACKEND_NOT_AVAILABLE', 'The local installer requires Valkey and volume-backed release storage')
  }
  if (plan.proposedChanges[0] === 'blocked-existing-release') {
    throw refused('EXISTING_RELEASE', 'This local workflow can install or retry the same release; use a different local environment for another release')
  }
  if (!await approve(plan)) throw new CliError('APPROVAL_REQUIRED', 6, 'Provide --yes or confirm the local deployment')

  const project = plan.target.project
  const stateRoot = process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state')
  const directory = join(stateRoot, 'next-infra', fingerprint(context), project)
  const lock = join(directory, 'lock')
  try {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    mkdirSync(lock, { mode: 0o700 })
  } catch {
    throw refused('PROJECT_LOCKED', 'The local project is locked or its private state is unavailable')
  }
  try {
    const latest = previewDeployment(configuration, environment, toolkitVersion, context)
    if (latest.expectedStateRevision !== plan.expectedStateRevision ||
        latest.proposedChanges[0] !== plan.proposedChanges[0] || latest.imageId !== plan.imageId ||
        latest.valkeyImageId !== plan.valkeyImageId ||
        latest.hasExistingResources !== plan.hasExistingResources ||
        JSON.stringify(latest.expectedCache) !== JSON.stringify(plan.expectedCache)) {
      throw refused('STATE_CHANGED', 'The local project changed while deployment was being confirmed; rerun the command')
    }
    if (latest.proposedChanges[0] === 'none') return { outcome: 'unchanged', plan }
    if (!latest.expectedStateRevision) await checkPort(configuration.port)
    const inputs = composeInput(plan, runtimeEnvironment, credential(directory, !latest.hasExistingResources))
    const result = docker(['compose', '--env-file', '/dev/null', '--project-name', project, '-f', '-', 'up',
      '--detach', '--wait', '--wait-timeout', '45', '--no-recreate', '--pull', 'never'], { ...inputs, endpoint: context, timeout: 60_000 })
    if (result.status !== 0) throw refused('DEPLOYMENT_INCOMPLETE', 'Compose could not make the application healthy; inspect the local project with status')
    const { app: current, cache } = observed(project, context, plan.valkeyImageId)
    if (cache?.health !== 'healthy' || cache.state !== 'running' ||
        current?.health !== 'healthy' || current.state !== 'running' ||
        current.imageId !== plan.imageId || current.fingerprint !== plan.configurationFingerprint) {
      throw refused('DEPLOYMENT_INCOMPLETE', 'The application did not reach the expected healthy state')
    }
    return { outcome: 'healthy', plan, revision: current.revision }
  } finally {
    rmdirSync(lock)
  }
}

export function doctor(configuration) {
  const checks = [
    ['Docker Engine', ['version', '--format', '{{.Server.Version}}']],
    ['Docker Compose', ['compose', 'version', '--short']],
    ['Pinned application image', ['image', 'inspect', '--format', '{{.Id}}', configuration.image]],
    ['Pinned Valkey image', ['image', 'inspect', '--format', '{{.Id}}', valkey]],
  ].map(([name, args]) => ({ name, status: docker(args).status === 0 ? 'ready' : 'unavailable' }))
  return { checks, measurements: { cache: { status: 'unavailable' }, capacity: { status: 'unavailable' } } }
}

export function inspectProject(configuration, environment) {
  const endpoint = localContext()
  const project = projectName(configuration, environment)
  const { app: application, cache } = observed(project, endpoint)
  return { project, application, cache, measurements: { cache: { status: 'unavailable' } } }
}
