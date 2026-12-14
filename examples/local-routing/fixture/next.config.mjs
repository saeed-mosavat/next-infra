import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const { release } = JSON.parse(readFileSync(new URL('./release.json', import.meta.url)))

export default {
  output: 'standalone',
  outputFileTracingRoot: fileURLToPath(new URL('../..', import.meta.url)),
  generateBuildId: async () => `build-${release}`,
  deploymentId: `deployment-${release}`,
  env: { NEXT_PUBLIC_ROUTING_RELEASE: release },
  experimental: { cpus: 2 },
}
