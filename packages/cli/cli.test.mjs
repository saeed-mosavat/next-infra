import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('./cli.mjs', import.meta.url))
const image = 'node:26.15.0-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f'

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'next-infra-cli-test-'))
  t.after(() => rmSync(cwd, { force: true, recursive: true }))
  return {
    cwd,
    put: (name, value) => writeFileSync(join(cwd, name), value),
    run: (args, options = {}) => {
      const result = spawnSync(process.execPath, [cli, '--json', ...args], { encoding: 'utf8', cwd, ...options })
      assert.ifError(result.error)
      const data = JSON.parse(result.stdout || result.stderr)
      return { ...result, data }
    },
  }
}

const base = `schemaVersion: 1
app: sample
image: ${image}
storage:
  profile: local-volumes
`

test('wizard and handwritten YAML produce identical validated settings', (t) => {
  const { put, run } = fixture(t)
  const wizard = run(['init'], { input: `sample\n${image}\nlocal-volumes\n3000\n` })
  assert.equal(wizard.status, 0, wizard.stderr)
  const generated = run(['validate', '--environment', 'local'])
  assert.equal(generated.status, 0, generated.stderr)
  put('handwritten.yaml', base)
  const handwritten = run(['validate', '--environment', 'local', '--config', 'handwritten.yaml'])
  assert.equal(handwritten.status, 0, handwritten.stderr)
  assert.deepEqual(handwritten.data.result.configuration, generated.data.result.configuration)
  put('overrides.yaml', 'runtime:\n  backend: valkey\n')
  const customized = run(['init', '--app', 'sample', '--image', image, '--overrides', 'overrides.yaml',
    '--config', 'customized.yaml'])
  assert.equal(customized.status, 0, customized.stderr)
  const overridden = run(['config', 'show', '--environment', 'local', '--config', 'customized.yaml'])
  assert.equal(overridden.data.result.sources['storage.roles.runtime.backend'], 'customized.yaml')
  assert.equal(handwritten.data.schemaVersion, 1)
})

test('the preview records winning sources without exposing private values', (t) => {
  const { cwd, put, run } = fixture(t)
  assert.equal(spawnSync('git', ['init', '-q'], { cwd }).status, 0)
  put('.gitignore', '.env\n.env.*\n')
  put('next-infra.yaml', base + 'variables:\n  PRIVATE_VALUE: ${PRIVATE_INPUT}\n')
  put('.env', 'PRIVATE_INPUT=private-from-file-42\n')
  mkdirSync(join(cwd, 'next-infra'))
  put('next-infra/local.yaml', 'port: 9321\n')

  const environment = { ...process.env, PRIVATE_INPUT: 'private-from-process-82' }
  const preview = run(['config', 'show', '--environment', 'local'], { env: environment })
  assert.equal(preview.status, 0, preview.stderr)
  assert.equal(preview.data.result.configuration.port, 9321)
  assert.equal(preview.data.result.sources.port, 'next-infra/local.yaml')
  assert.equal(preview.data.result.sources['variables.PRIVATE_VALUE'], 'process environment')
  assert.doesNotMatch(preview.stdout + preview.stderr, /private-from-/)

  const fromFile = run(['config', 'show', '--environment', 'local'], {
    env: Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== 'PRIVATE_INPUT')),
  })
  assert.equal(fromFile.status, 0)
  assert.equal(fromFile.data.result.sources['variables.PRIVATE_VALUE'], '.env')
  assert.doesNotMatch(fromFile.stdout + fromFile.stderr, /private-from-/)
  assert.equal(readFileSync(join(cwd, '.env'), 'utf8'), 'PRIVATE_INPUT=private-from-file-42\n')
})

test('validation failure and malformed YAML report only a stable error', (t) => {
  const { put, run } = fixture(t)
  put('next-infra.yaml', base + 'variables:\n  PRIVATE_VALUE: ${NEXT_INFRA_ABSENT_TEST_VALUE}\n')
  const missing = run(['plan', '--environment', 'local'])
  assert.equal(missing.status, 3)
  assert.equal(missing.data.error.code, 'REQUIRED_INPUT_MISSING')
  assert.match(missing.data.error.message, /variables\.PRIVATE_VALUE/)

  put('next-infra.yaml', base + 'variables:\n  PRIVATE_VALUE: [private-invalid-value\n')
  const malformed = run(['validate', '--environment', 'local'])
  assert.equal(malformed.status, 3)
  assert.equal(malformed.data.error.code, 'INVALID_CONFIGURATION')
  assert.doesNotMatch(malformed.stderr + malformed.stdout, /private-invalid-value/)
})

test('overriding one S3 role leaves other profile roles and references unchanged', (t) => {
  const { put, run } = fixture(t)
  const roleConfiguration = ['runtime', 'assets', 'history'].map((role) => `    ${role}:
      endpoint: \${EXTERNAL_ENDPOINT}
      bucket: \${${role.toUpperCase()}_BUCKET}
      credential: \${${role.toUpperCase()}_CREDENTIAL}`).join('\n')
  put('next-infra.yaml', `schemaVersion: 1
app: sample
image: ${image}
storage:
  profile: s3
  overrides:
${roleConfiguration}
`)
  const env = {
    ...process.env,
    EXTERNAL_ENDPOINT: 'https://private-endpoint.example',
    RUNTIME_BUCKET: 'runtime-private', ASSETS_BUCKET: 'assets-private', HISTORY_BUCKET: 'history-private',
    RUNTIME_CREDENTIAL: 'runtime-credential', ASSETS_CREDENTIAL: 'assets-credential', HISTORY_CREDENTIAL: 'history-credential',
  }
  const input = run(['config', 'show', '--environment', 'local'], { env })
  assert.equal(input.status, 0)
  put('next-infra.yaml', `schemaVersion: 1
app: sample
image: ${image}
storage:
  profile: s3
  overrides:
${roleConfiguration.replace(/    assets:[\s\S]*?(?=    history:)/, '    assets:\n      backend: volume\n')}
`)
  const updated = run(['config', 'show', '--environment', 'local'], { env })
  assert.equal(updated.status, 0)
  const initialRoles = input.data.result.configuration.storage.roles
  const updatedRoles = updated.data.result.configuration.storage.roles
  assert.deepEqual(updatedRoles.assets, { backend: 'volume' })
  assert.deepEqual(updatedRoles.runtime, initialRoles.runtime)
  assert.deepEqual(updatedRoles.history, initialRoles.history)
  assert.doesNotMatch(updated.stdout + updated.stderr, /runtime-credential|private-endpoint/)
})

test('Compose plans and unattended install use immutable image references and repeat without mutation', {
  skip: process.env.NEXT_INFRA_TEST_DOCKER !== '1',
}, async (t) => {
  const { cwd, put, run } = fixture(t)
  const { createServer } = await import('node:net')
  const server = createServer()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise((resolve) => server.close(resolve))
  const app = 'workflow-' + randomBytes(6).toString('hex')
  const project = `next-infra_${app}_local`
  const tag = `${project}:fixture`
  const docker = (args, options = {}) => {
    const result = spawnSync('docker', args, { cwd, encoding: 'utf8', ...options })
    assert.equal(result.status, 0, result.stderr)
    return result.stdout.trim()
  }
  t.after(() => {
    const configuration = JSON.stringify({
      services: { app: { image: tag }, valkey: { image: tag } },
      volumes: { valkey: {}, assets: {}, history: {} },
    })
    docker(['compose', '-p', project, '-f', '-', 'down', '--volumes', '--remove-orphans'], { input: configuration, cwd: process.cwd() })
    docker(['image', 'rm', tag], { cwd: process.cwd() })
  })

  put('Dockerfile', `FROM ${image}
COPY fixture.mjs /fixture.mjs
USER node
ENTRYPOINT ["node", "/fixture.mjs"]
`)
  put('fixture.mjs', `import { createServer } from 'node:http'
createServer((req, res) => {
  const configured = process.env.APPLICATION_INPUT === 'fixture-value-hidden-853'
  res.writeHead(configured ? 200 : 503)
  res.end(configured ? 'fixture setting applied' : 'fixture setting missing')
}).listen(3000, '0.0.0.0')`)
  docker(['build', '--quiet', '-t', tag, '.'])
  const digest = docker(['image', 'inspect', '--format', '{{.Id}}', tag])
  const env = { ...process.env, XDG_STATE_HOME: join(cwd, 'state'), PRIVATE_INPUT: 'fixture-value-hidden-853' }
  const wizard = run(['init'], { input: `${app}\n${digest}\nlocal-volumes\n${port}\n` })
  assert.equal(wizard.status, 0, wizard.stderr)
  const generated = run(['plan', '--environment', 'local'], { env })
  assert.equal(generated.status, 0, generated.stderr)
  const handwritten = `schemaVersion: 1
app: ${app}
image: ${digest}
port: ${port}
storage:
  profile: local-volumes
`
  put('handwritten.yaml', handwritten)
  assert.deepEqual(
    run(['plan', '--environment', 'local', '--config', 'handwritten.yaml'], { env }).data,
    generated.data,
  )

  put('next-infra.yaml', handwritten + 'variables:\n  APPLICATION_INPUT: ${PRIVATE_INPUT}\n')
  const declined = run(['deploy', '--environment', 'local'], { env })
  assert.equal(declined.status, 6, declined.stderr)
  const empty = run(['status', '--environment', 'local'], { env })
  assert.equal(empty.data.result.application, null)

  put('missing-image.yaml', handwritten.replace(digest, 'sha256:' + '0'.repeat(64)))
  const unavailable = run(['deploy', '--environment', 'local', '--yes', '--config', 'missing-image.yaml'], { env })
  assert.equal(unavailable.status, 4)
  assert.equal(unavailable.data.error.code, 'PREREQUISITE_UNAVAILABLE')
  assert.equal(run(['status', '--environment', 'local'], { env }).data.result.application, null)

  const preview = run(['plan', '--environment', 'local', '--out', 'plan.json'], { env })
  assert.equal(preview.status, 0, preview.stderr)
  const saved = readFileSync(join(cwd, 'plan.json'), 'utf8')
  assert.equal(JSON.parse(saved).imageDigest, digest)
  assert.doesNotMatch(saved, /fixture-value-hidden/)
  assert.equal(run(['plan', '--environment', 'local', '--out', 'plan.json'], { env }).status, 7)
  const first = run(['deploy', '--environment', 'local', '--yes'], { env })
  assert.equal(first.status, 0, first.stderr)
  assert.equal(first.data.result.outcome, 'healthy')
  assert.doesNotMatch(first.stdout + first.stderr, /fixture-value-hidden/)
  const before = run(['status', '--environment', 'local'], { env }).data.result.application
  assert.equal(before.health, 'healthy')
  assert.equal(await (await fetch(`http://127.0.0.1:${port}/`)).text(), 'fixture setting applied')
  const repeat = run(['deploy', '--environment', 'local', '--yes'], { env })
  assert.equal(repeat.status, 0, repeat.stderr)
  assert.equal(repeat.data.result.outcome, 'unchanged')
  const after = run(['status', '--environment', 'local'], { env }).data.result.application
  assert.deepEqual(after, before)
  assert.equal(run(['releases', '--environment', 'local'], { env }).data.result.releases[0].state, 'active')
  docker(['stop', '-t', '1', project + '-valkey-1'])
  assert.equal(run(['releases', '--environment', 'local'], { env }).data.result.releases[0].state, 'incomplete')
  const resumed = run(['deploy', '--environment', 'local', '--yes'], { env })
  assert.equal(resumed.status, 0, resumed.stderr)
  assert.equal(run(['releases', '--environment', 'local'], { env }).data.result.releases[0].state, 'active')
  const diagnostics = run(['doctor', '--environment', 'local'], { env })
  assert.equal(diagnostics.data.result.measurements.cache.status, 'unavailable')
  assert.ok(diagnostics.data.result.checks.every(({ status }) => status === 'ready'))

  const pin = 'valkey/valkey:9.2.2-alpine@sha256:ae04a5023e8dcdcf6aee74542ca38e1e55769bad888e7b2fb99c232b6a63b21a'
  function createCache(image) {
    return docker(['create', '--label', 'com.docker.compose.project=' + project,
      '--label', 'com.docker.compose.service=valkey', '--label', 'io.next-infra.local=' + project, image])
  }
  const duplicate = createCache(pin)
  try {
    assert.equal(run(['deploy', '--environment', 'local', '--yes'], { env }).data.error.code, 'PROJECT_OWNERSHIP_CONFLICT')
  } finally {
    docker(['rm', duplicate])
  }
  docker(['rm', '-f', project + '-valkey-1'])
  const wrongImage = createCache(tag)
  try {
    const stale = run(['deploy', '--environment', 'local', '--yes'], { env })
    assert.equal(stale.data.error.code, 'VALKEY_IMAGE_MISMATCH')
    assert.equal(docker(['inspect', '--format', '{{.State.Status}}', wrongImage]), 'created')
  } finally {
    docker(['rm', wrongImage])
  }
})
