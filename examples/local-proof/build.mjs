import { fileURLToPath } from 'node:url'
import { fixtureOrigin, processLog } from '../framework-probes/probe/lab.mjs'

export const project = fileURLToPath(new URL('../framework-probes/', import.meta.url))

export async function build({ origin, env = process.env }) {
  const builder = processLog(process.execPath, [`${project}node_modules/next/dist/bin/next`, 'build'], {
    cwd: project,
    env: { ...env, CI: '1', NEXT_TELEMETRY_DISABLED: '1', PROBE_ORIGIN: origin.url },
  })
  const code = await builder.done
  if (code !== 0) throw new Error(builder.output)
  return builder.output
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const origin = await fixtureOrigin()
  try { process.stdout.write(await build({ origin })) } finally { await origin.stop() }
}
