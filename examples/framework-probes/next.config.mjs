import { fileURLToPath } from 'node:url'

const candidate = process.env.PROBE_CANDIDATE ?? 'native'
const plural = process.env.PROBE_PLURAL === '1'
const localProof = process.env.PROBE_LOCAL_PROOF === '1' || candidate === 'local-proof'

/** @type {import('next').NextConfig} */
const config = {
  output: 'standalone',
  pageExtensions: [
    'shared.tsx', 'shared.ts',
    ...(plural ? ['plural.tsx', 'plural.ts'] : ['singular.tsx', 'singular.ts']),
    ...(localProof ? ['local.tsx', 'local.ts'] : []),
  ],
  outputFileTracingRoot: fileURLToPath(new URL('../..', import.meta.url)),
  outputFileTracingIncludes: { '/*': ['./handlers/**/*'] },
  generateBuildId: async () => process.env.PROBE_RELEASE ?? 'release-a',
  deploymentId: process.env.PROBE_RELEASE ?? 'release-a',
  images: {
    customCacheHandler: process.env.PROBE_IMAGES === '1',
    ...(process.env.PROBE_IMAGE_VARIANTS === '1' && {
      qualities: [60, 75],
      minimumCacheTTL: 8,
      localPatterns: [{ pathname: '/api/image-source' }],
    }),
  },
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
  const handler = candidate === 'local-proof' ? 'local-proof/handler.cjs' : 'singular.cjs'
  config.cacheHandler = fileURLToPath(new URL(`./handlers/${handler}`, import.meta.url))
}

if (localProof) {
  config.rewrites = async () => [{ source: '/rewritten-pages/:slug', destination: '/pages-isr/:slug' }]
}

if (process.env.PROBE_ROUTING_VARIANTS === '1') {
  config.basePath = '/proof'
  config.i18n = { locales: ['en', 'sv'], defaultLocale: 'en', localeDetection: false }
  config.redirects = async () => [{ source: '/redirected-pages/:slug', destination: '/pages-isr/:slug', permanent: false }]
}

export default config
