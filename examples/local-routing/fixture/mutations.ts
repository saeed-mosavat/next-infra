import { appendFile, readFile } from 'node:fs/promises'

const counters = '/tmp/routing-mutations.txt'

export async function increment(kind: 'action' | 'ordinary') {
  await appendFile(counters, `${kind}\n`)
}

export async function counts() {
  const lines = (await readFile(counters, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
    return ''
  })).split('\n')
  return {
    release: process.env.NEXT_PUBLIC_ROUTING_RELEASE,
    action: lines.filter(line => line === 'action').length,
    ordinary: lines.filter(line => line === 'ordinary').length,
  }
}
