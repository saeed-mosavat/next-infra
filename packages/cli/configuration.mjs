import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, basename, join } from 'node:path'
import { parseEnv } from 'node:util'
import { parseDocument } from 'yaml'
import { CliError, invalid, usage } from './errors.mjs'

const identifier = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const imageDigest = /^(?:[a-z0-9][a-z0-9._:/-]*@)?sha256:[0-9a-f]{64}$/
const variable = /^[A-Z_][A-Z_0-9]*$/
const reference = /^\$\{([A-Z_][A-Z_0-9]*)\}$/
const roleModes = {
  runtime: ['valkey', 'hybrid'],
  assets: ['volume', 's3'],
  history: ['volume', 's3'],
}
const profileDefaults = {
  'local-volumes': { runtime: 'valkey', assets: 'volume', history: 'volume' },
  s3: { runtime: 'hybrid', assets: 's3', history: 's3' },
}

function record(value, field, keys) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw invalid(`${field} must be a mapping`)
  }
  if (keys && Object.keys(value).some((key) => !keys.includes(key))) {
    throw invalid(`${field} contains an unknown setting`)
  }
  return value
}

export function assertEnvironment(environment) {
  if (!identifier.test(environment ?? '') || environment.length > 20) {
    throw usage('Specify --environment using a lower-case name of up to 20 characters')
  }
}

function rawFile(path, optional = false) {
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    if (optional && error.code === 'ENOENT') return null
    throw invalid('A required configuration file could not be read')
  }
}

function document(input, location) {
  if (input.length > 256 * 1024) throw invalid(`${location} exceeds the configuration size limit`)
  try {
    const yaml = parseDocument(input, { schema: 'core' })
    if (!yaml.errors.length && !yaml.warnings.length) {
      return record(yaml.toJS({ maxAliasCount: 0 }), 'configuration')
    }
  } catch {}
  throw invalid(`${location} must contain one valid YAML mapping without aliases`)
}

function override(base, patch) {
  return Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(patch)])].map((key) => {
    if (!Object.hasOwn(patch, key)) return [key, base[key]]
    const left = base[key]
    const right = patch[key]
    if (left && right && typeof left === 'object' && typeof right === 'object' &&
        !Array.isArray(left) && !Array.isArray(right)) {
      return [key, override(left, right)]
    }
    return [key, right]
  }))
}

function dotenv(path, name) {
  const input = rawFile(path, true)
  if (input === null) return {}
  const result = spawnSync('git', ['check-ignore', '--quiet', '--', name], {
    cwd: dirname(path), stdio: 'ignore',
  })
  if (result.status !== 0) throw invalid(`${name} must be ignored by Git before it can supply private values`)
  try {
    return parseEnv(input)
  } catch {
    throw invalid(`${name} could not be read as an environment file`)
  }
}

function shape(raw) {
  record(raw, 'configuration', ['schemaVersion', 'app', 'image', 'port', 'storage', 'variables'])
  if (raw.schemaVersion !== 1) throw invalid('schemaVersion must be 1')
  if (typeof raw.app !== 'string' || !identifier.test(raw.app) || raw.app.length > 24) {
    throw invalid('app must be a lower-case name of up to 24 characters')
  }
  if (typeof raw.image !== 'string' || !imageDigest.test(raw.image)) {
    throw invalid('image must be an immutable SHA-256 digest or an image reference pinned by digest')
  }
  const port = raw.port ?? 3000
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw invalid('port must be an integer from 1024 to 65535')
  const storage = record(raw.storage ?? {}, 'storage', ['profile', 'overrides'])
  const profile = storage.profile ?? 'local-volumes'
  if (typeof profile !== 'string' || !Object.hasOwn(profileDefaults, profile)) {
    throw invalid('storage.profile must be local-volumes or s3')
  }
  const overrides = record(storage.overrides ?? {}, 'storage.overrides', Object.keys(roleModes))
  const roles = {}
  const credentialReferences = new Set()
  for (const [role, modes] of Object.entries(roleModes)) {
    const field = `storage.overrides.${role}`
    const supplied = record(overrides[role] ?? {}, field, ['backend', 'endpoint', 'bucket', 'credential'])
    const backend = supplied.backend ?? profileDefaults[profile][role]
    if (!modes.includes(backend)) throw invalid(`${field}.backend is unsupported`)
    const external = backend === 's3' || backend === 'hybrid'
    const references = ['endpoint', 'bucket', 'credential']
    if (external && references.some((key) => !Object.hasOwn(supplied, key))) {
      throw invalid(`${field} requires endpoint, bucket and credential references`)
    }
    if (!external && references.some((key) => Object.hasOwn(supplied, key))) {
      throw invalid(`${field} cannot use S3 references with this backend`)
    }
    if (external) {
      if (typeof supplied.credential !== 'string' || credentialReferences.has(supplied.credential)) {
        throw invalid(`${field} requires a distinct credential reference`)
      }
      credentialReferences.add(supplied.credential)
    }
    roles[role] = { backend, ...supplied }
  }
  const variables = record(raw.variables ?? {}, 'variables')
  const reserved = ['HOSTNAME', 'PORT', 'REDIS_URL', 'NEXT_TELEMETRY_DISABLED']
  if (Object.keys(variables).some((key) => !variable.test(key) ||
      reserved.includes(key) || key.startsWith('NEXT_INFRA_'))) {
    throw invalid('variables contains an invalid or reserved application variable name')
  }
  return { schemaVersion: 1, app: raw.app, image: raw.image, port, storage: { profile, roles }, variables }
}

function resolveReference(value, field, layers) {
  const name = typeof value === 'string' && reference.exec(value)?.[1]
  if (!name) throw invalid(`${field} must use a ${'${VARIABLE}'} reference`)
  for (const [source, entries] of layers) {
    if (Object.hasOwn(entries, name) && entries[name] !== '') return [entries[name], source]
    if (Object.hasOwn(entries, name)) break
  }
  throw new CliError('REQUIRED_INPUT_MISSING', 3, `Provide the required input for ${field}`)
}

export function readStorageOverrides(path) {
  return document(rawFile(path), 'Storage overrides')
}

export function validateShape(raw) {
  return shape(raw)
}

export function readConfiguration(path, environment) {
  assertEnvironment(environment)
  const baseName = basename(path)
  const base = document(rawFile(path), 'Base configuration')
  const overlayName = `next-infra/${environment}.yaml`
  const content = rawFile(join(dirname(path), overlayName), true)
  const overlay = content === null ? {} : document(content, 'Environment configuration')
  const configuration = shape(override(base, overlay))
  const sources = {}
  const referenceSources = {}
  for (const field of ['schemaVersion', 'app', 'image', 'port']) {
    sources[field] = field in overlay ? overlayName : field in base ? baseName : 'default'
  }
  sources['storage.profile'] = Object.hasOwn(overlay.storage ?? {}, 'profile') ? overlayName
    : Object.hasOwn(base.storage ?? {}, 'profile') ? baseName : 'default'

  const localEnvironment = `.env.${environment}`
  const layers = [
    ['process environment', process.env],
    [localEnvironment, dotenv(join(dirname(path), localEnvironment), localEnvironment)],
    ['.env', dotenv(join(dirname(path), '.env'), '.env')],
  ]
  const runtimeEnvironment = {}
  for (const [key, value] of Object.entries(configuration.variables)) {
    const field = `variables.${key}`
    const [resolved, source] = resolveReference(value, field, layers)
    sources[field] = source
    referenceSources[field] = Object.hasOwn(overlay.variables ?? {}, key) ? overlayName : baseName
    runtimeEnvironment[key] = resolved
  }
  for (const [role, roleSettings] of Object.entries(configuration.storage.roles)) {
    for (const [key, value] of Object.entries(roleSettings)) {
      const field = `storage.roles.${role}.${key}`
      if (key === 'backend') {
        sources[field] = Object.hasOwn(overlay.storage?.overrides?.[role] ?? {}, key) ? overlayName
          : Object.hasOwn(base.storage?.overrides?.[role] ?? {}, key) ? baseName : sources['storage.profile']
        continue
      }
      const [resolved, source] = resolveReference(value, field, layers)
      sources[field] = source
      referenceSources[field] = Object.hasOwn(overlay.storage?.overrides?.[role] ?? {}, key) ? overlayName : baseName
      runtimeEnvironment[`NEXT_INFRA_${role.toUpperCase()}_${key.toUpperCase()}`] = resolved
    }
  }
  return { configuration, runtimeEnvironment, sources, referenceSources }
}
