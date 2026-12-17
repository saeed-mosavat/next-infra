#!/usr/bin/env node
import { createInterface } from 'node:readline'
import { linkSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { stringify } from 'yaml'
import { assertEnvironment, readConfiguration, readStorageOverrides, validateShape } from './configuration.mjs'
import { deploy, doctor, inspectProject, previewDeployment } from './compose.mjs'
import { CliError, usage } from './errors.mjs'

const toolkitVersion = JSON.parse(readFileSync(new URL('./package.json', import.meta.url))).version
const help = `next-infra init [--app NAME --image DIGEST --profile PROFILE --port PORT] [--overrides FILE]
next-infra validate | config show | plan [--out FILE] | deploy [--yes]
next-infra doctor | status | releases

Choose --environment NAME for deployment commands. Use --config FILE to select
a base file (default next-infra.yaml) and --json for structured output.`
const actions = new Set(['validate', 'config show', 'plan', 'deploy', 'doctor', 'status', 'releases'])

function argumentsForCommand() {
  let parsed
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
        config: { type: 'string' }, environment: { type: 'string' },
        out: { type: 'string' }, yes: { type: 'boolean' },
        app: { type: 'string' }, image: { type: 'string' }, profile: { type: 'string' }, port: { type: 'string' }, overrides: { type: 'string' },
      },
    })
  } catch {
    throw usage('Invalid CLI arguments. Run next-infra --help')
  }
  return { action: parsed.positionals.join(' '), options: parsed.values }
}

function persist(path, contents) {
  let staging
  try {
    staging = mkdtempSync(join(dirname(path), '.next-infra-write-'))
    const temporary = join(staging, 'contents')
    writeFileSync(temporary, contents, { flag: 'wx', mode: 0o600 })
    linkSync(temporary, path)
  } catch (error) {
    throw new CliError('OUTPUT_UNAVAILABLE', 7, error.code === 'EEXIST'
      ? 'Output already exists; choose a different file'
      : 'The requested output could not be saved')
  } finally {
    if (staging) rmSync(staging, { recursive: true, force: true })
  }
}

async function setup(file, options) {
  let { app, image, port, profile } = options
  if (app === undefined && image === undefined && profile === undefined && port === undefined) {
    const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
    const answers = input[Symbol.asyncIterator]()
    async function ask(question) {
      process.stderr.write(question + '\n')
      const answer = await answers.next()
      if (answer.done) throw usage('Setup ended before all answers were supplied')
      return answer.value.trim()
    }
    try {
      app = await ask('Application name')
      image = await ask('Immutable application image')
      profile = await ask('Storage profile [local-volumes]')
      port = await ask('Loopback port [3000]')
    } finally {
      input.close()
    }
  }
  const config = {
    schemaVersion: 1,
    app,
    image,
    port: port ? Number(port) : 3000,
    storage: { profile: profile || 'local-volumes' },
  }
  if (config.storage.profile === 's3') {
    config.storage.overrides = Object.fromEntries(['runtime', 'assets', 'history'].map((role) => [
      role, Object.fromEntries(['endpoint', 'bucket', 'credential'].map((setting) => [
        setting, '${NEXT_INFRA_S3_' + role.toUpperCase() + '_' + setting.toUpperCase() + '}',
      ])),
    ]))
  }
  if (options.overrides) {
    config.storage.overrides = readStorageOverrides(resolve(options.overrides))
  }
  validateShape(config)
  // Omit defaults so a handwritten equivalent has the same source and plan.
  if (config.port === 3000) delete config.port
  persist(file, stringify(config))
  return { config: file }
}

async function approved(explicitApproval, plan) {
  if (explicitApproval) return true
  if (!process.stdin.isTTY) return false
  const prompt = createInterface({ input: process.stdin, output: process.stderr })
  try {
    return await new Promise((resolve) => prompt.question(`Deploy ${plan.release} to ${plan.target.project}? Type yes to continue. `, resolve)) === 'yes'
  } finally {
    prompt.close()
  }
}

async function command(action, options) {
  if (options.help) return { help }
  const file = resolve(options.config ?? 'next-infra.yaml')
  if (action === 'init') return setup(file, options)
  if (!actions.has(action)) throw usage('Choose a command. Run next-infra --help')
  assertEnvironment(options.environment)
  const { configuration, runtimeEnvironment, sources, referenceSources } = readConfiguration(file, options.environment)
  switch (action) {
    case 'validate':
    case 'config show': return { configuration, sources, referenceSources }
    case 'plan': {
      const plan = previewDeployment(configuration, options.environment, toolkitVersion)
      if (options.out) persist(resolve(options.out), JSON.stringify(plan, null, 2) + '\n')
      return plan
    }
    case 'deploy': return deploy({ configuration, runtimeEnvironment }, options.environment, toolkitVersion, (plan) => approved(options.yes, plan))
    case 'doctor': return doctor(configuration)
    case 'status': return inspectProject(configuration, options.environment)
    case 'releases': {
      const { project, application, cache } = inspectProject(configuration, options.environment)
      const releases = application ? [{
        release: application.release,
        state: application.health === 'healthy' && application.state === 'running' &&
          cache?.health === 'healthy' && cache.state === 'running' ? 'active' : 'incomplete',
        imageId: application.imageId,
      }] : []
      return { project, releases }
    }
  }
}

let structured = process.argv.includes('--json')
try {
  const { action, options } = argumentsForCommand()
  structured = options.json
  const result = await command(action, options)
  if (structured) console.log(JSON.stringify({ schemaVersion: 1, command: action, result }))
  else console.log(result.help ?? stringify(result).trimEnd())
} catch (error) {
  const failure = error instanceof CliError ? error : new CliError('INTERNAL_ERROR', 1, 'The operation could not be completed')
  if (structured) {
    console.error(JSON.stringify({ schemaVersion: 1, error: { code: failure.code, message: failure.message } }))
  } else console.error(`${failure.code} — ${failure.message}`)
  process.exitCode = failure.exitCode
}
