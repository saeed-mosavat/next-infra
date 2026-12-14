import { checkImages, observeImageCommits } from './images.mjs'
import { startHostLab } from './host.mjs'

const modes = [
  { name: 'native', candidate: 'native' },
  { name: 'local-proof/local-images', candidate: 'local-proof' },
  { name: 'local-proof/shared-images', candidate: 'local-proof', images: true },
]

if (process.version !== 'v26.15.0') throw new Error('Use Node.js 26.15.0 for comparable evidence')
const reports = []
for (const { name, ...options } of modes) {
  const lab = await startHostLab(options)
  try {
    if (lab.backend && lab.pins.valkey !== '9.2.2') throw new Error('Use Valkey 9.2.2 for comparable evidence')
    const report = await checkImages({
      ...lab, candidate: name, shared: options.images === true, control: reports[0],
      observeCommit: lab.backend ? observeImageCommits(lab.backend) : undefined,
      async restart() {
        await lab.b.stop()
        return lab.replica('B-restarted')
      },
    })
    reports.push(report)
    if (report.variants.some(({ status }) => status !== 'pass') || report.expiry.verdict !== 'pass') {
      process.exitCode = 1
    }
  } finally {
    await lab.stop()
  }
}
process.stdout.write(JSON.stringify(reports, null, 2) + '\n')
