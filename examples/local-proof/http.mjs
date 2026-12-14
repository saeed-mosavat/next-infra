import { createHash } from 'node:crypto'

export function httpReplica(replica, url) {
  return {
    replica,
    async request(path, { headers, sameOrigin, capture, timeout = 4000, ...options } = {}) {
      if (!path.startsWith('/') || path.startsWith('//')) throw new Error('Expected a local lab path')
      const started = performance.now()
      const response = await fetch(url + path, {
        ...options,
        headers: { ...headers, ...(sameOrigin && { Origin: url }), Connection: 'close' },
        redirect: 'manual', signal: AbortSignal.timeout(timeout),
      })
      const bytes = Buffer.from(await response.arrayBuffer())
      const body = bytes.toString()
      const attr = (name) => new RegExp(`data-${name}="([^"]+)"`).exec(body)?.[1]
      const type = response.headers.get('content-type')
      const json = type?.startsWith('application/json') ? JSON.parse(body) : undefined
      const fields = json?.pageProps ?? json
      return {
        replica, path, status: response.status, ms: Math.round(performance.now() - started),
        completedAt: Date.now(), cache: response.headers.get('x-nextjs-cache'), type,
        backend: response.headers.get('x-proof-backend'), etag: response.headers.get('etag'),
        location: response.headers.get('location'), marker: fields?.marker ?? attr('marker'),
        revision: fields?.revision ?? Number(attr('revision') || 0), count: fields?.count ?? Number(attr('count') || 0),
        sha256: createHash('sha256').update(bytes).digest('hex'),
        ...(json && { json }), ...(capture && { bytes, body }),
      }
    },
  }
}
