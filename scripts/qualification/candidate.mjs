import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const [directory, toolkitVersion] = process.argv.slice(2)
const files = [
  'runtime.tgz',
  'npm-sbom.spdx.json',
  'npm-licenses.json',
  'npm-audit-mjs.json',
  'npm-audit-mjs.exit',
  'npm-audit-ts.json',
  'npm-audit-ts.exit',
  'image-sbom.spdx.json',
  'image-vulnerabilities.json',
  'scan-summary.json',
  'build-mjs.json',
  'build-ts.json',
  'assets-mjs.sha256',
  'assets-ts.sha256',
  'registry-root.json',
  'registry-image.json',
  'registry-image-config.json',
]
const tarball = join(directory, 'runtime.tgz')
const packageJson = JSON.parse(execFileSync('tar', ['-xOf', tarball, 'package/package.json'], { encoding: 'utf8' }))
if (packageJson.version !== toolkitVersion) throw new Error('package toolkit version mismatch')
const archive = execFileSync('tar', ['-tf', tarball], { encoding: 'utf8' }).trim().split('\n')
for (const notice of ['LICENSE', 'NOTICE']) {
  if (!archive.includes(`package/${notice}`)) throw new Error(`package is missing ${notice}`)
}

const artifacts = []
for (const file of files) {
  const bytes = await readFile(join(directory, file))
  if (bytes.length === 0) throw new Error(`missing candidate evidence in ${file}`)
  if (file.endsWith('.json')) JSON.parse(bytes)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  artifacts.push({ file, sha256 })
}
await writeFile(join(directory, 'integrity.json'), JSON.stringify({ schemaVersion: 1, toolkitVersion, artifacts }, null, 2) + '\n')
