import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const verifier = fileURLToPath(new URL('./integrity.mjs', import.meta.url))

test('promotion gate accepts matching bytes and rejects a changed staged asset', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'next-infra-integrity-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const asset = join(directory, 'release-asset.txt')
  const manifest = join(directory, 'integrity.json')
  const body = 'known candidate bytes'
  writeFileSync(asset, body)
  writeFileSync(manifest, JSON.stringify({
    schemaVersion: 1,
    toolkitVersion: '0.0.0-qualification.0',
    artifacts: [{
      file: 'release-asset.txt',
      sha256: createHash('sha256').update(body).digest('hex'),
    }],
  }))

  const check = (version = '0.0.0-qualification.0') =>
    spawnSync(process.execPath, [verifier, manifest, version], { encoding: 'utf8' })

  assert.equal(check().status, 0)
  assert.match(check('0.0.0-qualification.1').stderr, /toolkit version mismatch/)
  writeFileSync(asset, 'changed candidate bytes')
  const changed = check()
  assert.equal(changed.status, 1)
  assert.match(changed.stderr, /checksum mismatch for release-asset\.txt/)
})
