import { deserialize } from 'node:v8'

export function observeValkey(client, namespace) {
  const prefix = `${namespace}:`
  return {
    client,
    async entries(kind) { return client.keys(`${prefix}entry:${kind ?? '*'}:*`) },
    async entry(key) {
      const value = await client.hGetAll(key)
      if (!value.body?.startsWith('1:')) return null
      const { value: data, lastModified, cacheControl } = deserialize(Buffer.from(value.body.slice(2), 'base64'))
      return { kind: data.kind, data, lastModified, cacheControl,
        epoch: Number(value.epoch), generation: Number(value.generation) }
    },
    async receipts() {
      const rows = await client.keys(`${prefix}receipt:*`)
      return Promise.all(rows.map(async (row) => ({ operation: row.slice(`${prefix}receipt:`.length), generation: Number(await client.get(row)) })))
    },
    async tag(name) {
      const value = await client.get(`${prefix}tag:${name}`)
      return value ? JSON.parse(value) : null
    },
    removeTag(name) { return client.del(`${prefix}tag:${name}`) },
    epoch() { return client.get(`${prefix}epoch`).then((value) => Number(value ?? 0)) },
  }
}
