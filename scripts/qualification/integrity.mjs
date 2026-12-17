import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const [manifestPath, expectedVersion] = process.argv.slice(2)
try {
  if (!manifestPath || !expectedVersion) throw new Error('usage: node integrity.mjs <manifest> <expected-version>')
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  if (manifest.schemaVersion !== 1) throw new Error('unsupported integrity manifest schema')
  if (manifest.toolkitVersion !== expectedVersion) throw new Error('toolkit version mismatch')
  if (!Array.isArray(manifest.artifacts) || !manifest.artifacts.length) throw new Error('missing artifacts')
  const seen = new Set()
  for (const { file, sha256 } of manifest.artifacts) {
    if (!/^[\w][\w.-]*$/.test(file) || !/^[0-9a-f]{64}$/.test(sha256) || seen.has(file)) {
      throw new Error('invalid artifact descriptor')
    }
    seen.add(file)
    const path = join(dirname(manifestPath), file)
    if (!(await lstat(path)).isFile()) throw new Error(`expected a regular file for ${file}`)
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(path)) hash.update(chunk)
    if (hash.digest('hex') !== sha256) throw new Error(`checksum mismatch for ${file}`)
  }
  console.log(`Verified ${seen.size} staged artifacts for ${expectedVersion}`)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
