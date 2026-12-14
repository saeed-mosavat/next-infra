import { fileURLToPath } from 'node:url'

const candidate = process.env.PROBE_CANDIDATE ?? 'native'
const plural = process.env.PROBE_PLURAL === '1'

/** @type {import('next').NextConfig} */
const config = {
  output: 'standalone',
  pageExtensions: ['shared.tsx', 'shared.ts', plural ? 'plural.tsx' : 'singular.tsx', plural ? 'plural.ts' : 'singular.ts'],
  outputFileTracingRoot: fileURLToPath(new URL('../..', import.meta.url)),
  outputFileTracingIncludes: { '/*': ['./handlers/**/*'] },
  generateBuildId: async () => process.env.PROBE_RELEASE ?? 'release-a',
  deploymentId: process.env.PROBE_RELEASE ?? 'release-a',
  images: { customCacheHandler: process.env.PROBE_IMAGES === '1' },
  experimental: { cpus: 2 },
}

if (plural) {
  config.cacheComponents = true
  if (candidate === 'official') {
    config.cacheHandlers = {
      default: fileURLToPath(new URL('./handlers/plural.cjs', import.meta.url)),
      remote: fileURLToPath(new URL('./handlers/plural.cjs', import.meta.url)),
    }
  }
} else if (candidate !== 'native') {
  config.cacheMaxMemorySize = 0
  config.cacheHandler = fileURLToPath(new URL('./handlers/singular.cjs', import.meta.url))
}

export default config
