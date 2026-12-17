import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const [directory, mode] = process.argv.slice(2)
if (!directory || !['regression', 'promotion'].includes(mode)) throw new Error('Expected evidence directory and scan mode')

const read = async (file) => JSON.parse(await readFile(join(directory, file), 'utf8'))
const imageReport = await read('image-vulnerabilities.json')
if (imageReport.SchemaVersion !== 2 || imageReport.ArtifactType !== 'container_image'
    || !Array.isArray(imageReport.Results) || !imageReport.Results.length) {
  throw new Error('Trivy did not produce an image vulnerability report')
}

const image = { high: 0, critical: 0 }
for (const result of imageReport.Results) {
  for (const { Severity } of result.Vulnerabilities ?? []) {
    if (Severity === 'HIGH') image.high++
    if (Severity === 'CRITICAL') image.critical++
  }
}

const npm = {}
for (const extension of ['mjs', 'ts']) {
  const report = await read('npm-audit-' + extension + '.json')
  const exit = await read('npm-audit-' + extension + '.exit')
  const counts = report.metadata?.vulnerabilities
  if (report.error || report.auditReportVersion !== 2 || !report.vulnerabilities || !counts
      || ![counts.high, counts.critical].every((count) => Number.isSafeInteger(count) && count >= 0)
      || exit !== (counts.high + counts.critical > 0 ? 1 : 0)) {
    throw new Error('npm audit did not complete successfully for ' + extension)
  }
  npm[extension] = { high: counts.high, critical: counts.critical }
}

const blocked = [image, ...Object.values(npm)].some(({ high, critical }) => high + critical > 0)
const promotion = blocked ? 'blocked' : 'eligible'
const summary = { schemaVersion: 1, image, npm, promotion }
await writeFile(join(directory, 'scan-summary.json'), JSON.stringify(summary, null, 2) + '\n')
console.log('Vulnerability checks: ' + JSON.stringify(summary))
if (blocked && mode === 'promotion') process.exitCode = 3
