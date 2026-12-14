import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { appendFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const cwd = fileURLToPath(new URL('../', import.meta.url))
export const origin = process.env.ROUTING_URL ?? `http://127.0.0.1:${process.env.ROUTING_PORT ?? 18300}`
export const rolling = `http://127.0.0.1:${process.env.ROLLING_PORT ?? 18309}`
export const direct = {
  a: `http://127.0.0.1:${process.env.ROUTING_A_PORT ?? 18301}`,
  b: `http://127.0.0.1:${process.env.ROUTING_B_PORT ?? 18302}`,
}
export const profile = process.env.ROUTER_FIXTURE ?? 'hybrid'
assert.ok(['pages', 'app', 'hybrid'].includes(profile), `Unknown ROUTER_FIXTURE ${profile}`)
export const hasPages = profile !== 'app'
export const hasApp = profile !== 'pages'

export async function ctl(...args) {
  const { stdout } = await exec('./lab', ['control', ...args], { cwd })
  return JSON.parse(stdout)
}

export async function compose(...args) {
  await exec('docker', ['compose', ...args], { cwd })
}

export function request(path, headers = {}, options = {}) {
  return fetch(`${origin}${path}`, { redirect: 'manual', headers, ...options })
}

export async function counts() {
  return Promise.all(Object.values(direct).map(async url => (await fetch(`${url}/api/counts`)).json()))
}

export function deployment(id) {
  return { 'x-deployment-id': `deployment-${id}` }
}

export function assertBackend(response, id) {
  const headers = typeof response.headers === 'function' ? response.headers() : response.headers
  const actual = typeof headers.get === 'function' ? headers.get('x-routing-backend') : headers['x-routing-backend']
  assert.equal(actual, `release_${id}`)
}

export async function until(fn, description, ms = 10000) {
  const deadline = performance.now() + ms
  do {
    const result = await fn()
    if (result) return result
    await sleep(50)
  } while (performance.now() < deadline)
  throw new Error(`Timed out waiting for ${description}`)
}

export async function evidence(test, details) {
  const row = { profile, test, ...details }
  if (process.env.ROUTING_TRACE) await appendFile(process.env.ROUTING_TRACE, JSON.stringify(row) + '\n')
}
