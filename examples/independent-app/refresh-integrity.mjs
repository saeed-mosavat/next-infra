import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'

const lockPath = 'package-lock.json'
const lock = JSON.parse(await readFile(lockPath, 'utf8'))
const entry = lock.packages['node_modules/next-infra-qualification-fixture']
if (entry.resolved !== 'file:runtime.tgz') throw new Error('expected a packed fixture in the lockfile')
const hash = createHash('sha512').update(await readFile('runtime.tgz')).digest('base64')
entry.integrity = `sha512-${hash}`
await writeFile(lockPath, JSON.stringify(lock, null, 2) + '\n')
