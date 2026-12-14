const { createClient } = require('@redis/client')
const { CacheHandler } = require('@fortedigital/nextjs-cache-handler')
const { default: createHandler } = require('@fortedigital/nextjs-cache-handler/redis-strings')

const client = createClient({ url: process.env.REDIS_URL, disableOfflineQueue: true })
client.on('error', () => {})
if (process.env.NEXT_PHASE !== 'phase-production-build') client.connect().catch(() => {})

CacheHandler.onCreation(async () => ({
  handlers: [await createHandler({
    client, keyPrefix: 'forte:', sharedTagsKey: 'tags', sharedTagsTtlKey: 'tag-ttls',
  })],
}))

module.exports = CacheHandler
