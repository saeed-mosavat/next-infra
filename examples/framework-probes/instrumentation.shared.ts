export async function register() {
  const strategy = process.env.PROBE_SEED
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.PROBE_CANDIDATE !== 'forte' || !strategy) return

  const { createRequire } = await import('node:module')
  const require = createRequire(process.cwd() + '/server.js')
  const CacheHandler = require('./handlers/forte.cjs')
  const { registerInitialCache } = await import('@fortedigital/nextjs-cache-handler/instrumentation')
  await registerInitialCache(CacheHandler, { setOnlyIfNotExists: strategy === 'preserve' })
  console.log('PROBE ' + JSON.stringify({ event: 'seed-registered', strategy }))
}
