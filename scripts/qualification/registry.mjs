import { createHash } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const [endpoint, digest, version, output] = process.argv.slice(2)
const digestFormat = /^sha256:[0-9a-f]{64}$/
if (endpoint !== 'fixture-registry:5000' || !digestFormat.test(digest)) {
  throw new Error('the isolated fixture registry and an immutable digest are required')
}
const base = `http://${endpoint}/v2/qualification`
const timeout = () => AbortSignal.timeout(10_000)
const manifestTypes = [
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
  'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.v2+json',
].join(', ')

async function verifiedBytes(response, expected) {
  if (!response.ok) throw new Error(`registry response ${response.status}`)
  const bytes = Buffer.from(await response.arrayBuffer())
  const actual = 'sha256:' + createHash('sha256').update(bytes).digest('hex')
  if (actual !== expected) throw new Error('registry body digest mismatch')
  return bytes
}

async function manifestFor(reference) {
  if (!digestFormat.test(reference)) throw new Error('invalid image manifest digest')
  const response = await fetch(`${base}/manifests/${reference}`, {
    headers: { accept: manifestTypes },
    signal: timeout(),
  })
  if (response.headers.get('docker-content-digest') !== reference) {
    throw new Error('registry did not confirm the pushed manifest digest')
  }
  return verifiedBytes(response, reference)
}

const root = await manifestFor(digest)
const rootObject = JSON.parse(root)
let manifest = root
if (rootObject.manifests) {
  const linuxImages = rootObject.manifests.filter(({ platform }) =>
    platform?.os === 'linux' && ['amd64', 'arm64'].includes(platform.architecture))
  if (linuxImages.length !== 1) throw new Error('expected exactly one candidate image platform')
  manifest = await manifestFor(linuxImages[0].digest)
}
const { config } = JSON.parse(manifest)
if (!digestFormat.test(config?.digest)) throw new Error('image config digest is missing')
const configResponse = await fetch(`${base}/blobs/${config.digest}`, { signal: timeout() })
const settings = await verifiedBytes(configResponse, config.digest)
if (JSON.parse(settings).config?.Labels?.['org.opencontainers.image.version'] !== version) {
  throw new Error('image toolkit version mismatch')
}
await writeFile(join(output, 'registry-root.json'), root)
await writeFile(join(output, 'registry-image.json'), manifest)
await writeFile(join(output, 'registry-image-config.json'), settings)
console.log(`Verified registry descriptor ${digest} and image config ${config.digest}`)
