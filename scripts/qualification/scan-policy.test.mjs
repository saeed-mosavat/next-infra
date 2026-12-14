import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const policy = fileURLToPath(new URL('./scan-policy.mjs', import.meta.url))

test('regression reports inherited findings while promotion blocks them', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'next-infra-scan-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const write = (file, value) => writeFileSync(join(directory, file), JSON.stringify(value))
  for (const variant of ['mjs', 'ts']) {
    write(`npm-audit-${variant}.json`, { auditReportVersion: 2, vulnerabilities: {}, metadata: { vulnerabilities: { high: 0, critical: 0 } } })
    write(`npm-audit-${variant}.exit`, 0)
  }
  write('image-vulnerabilities.json', {
    SchemaVersion: 2, ArtifactType: 'container_image', Results: [{ Class: 'os-pkgs', Vulnerabilities: [{ Severity: 'CRITICAL' }] }],
  })

  const run = (mode) => spawnSync(process.execPath, [policy, directory, mode], { encoding: 'utf8' })
  assert.equal(run('regression').status, 0)
  const summary = JSON.parse(readFileSync(join(directory, 'scan-summary.json'), 'utf8'))
  assert.equal(summary.promotion, 'blocked')
  assert.equal(summary.image.critical, 1)
  assert.equal(run('promotion').status, 3)

  write('image-vulnerabilities.json', { SchemaVersion: 2, ArtifactType: 'container_image', Results: [{ Class: 'os-pkgs' }] })
  assert.equal(run('promotion').status, 0)

  write('npm-audit-mjs.json', { auditReportVersion: 2, vulnerabilities: {}, metadata: { vulnerabilities: { high: 1, critical: 0 } } })
  write('npm-audit-mjs.exit', 1)
  assert.equal(run('regression').status, 0)
  assert.equal(run('promotion').status, 3)

  write('npm-audit-mjs.json', { error: { code: 'ETIMEDOUT' } })
  assert.equal(run('regression').status, 1)
  assert.equal(run('promotion').status, 1)

  write('npm-audit-mjs.json', { auditReportVersion: 2, vulnerabilities: {}, metadata: { vulnerabilities: { high: 0, critical: 0 } } })
  write('npm-audit-mjs.exit', 0)
  write('image-vulnerabilities.json', { error: 'vulnerability database unavailable' })
  assert.equal(run('regression').status, 1)
  assert.equal(run('promotion').status, 1)
})
