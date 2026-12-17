import LocalProofHandler from '../framework-probes/handlers/local-proof/handler.cjs'

const handler = new LocalProofHandler()
process.on('message', async ({ method, args }) => {
  try {
    process.send({ value: await handler[method](...args) })
  } catch (error) {
    process.send({ error: error.name })
  }
})
process.send('ready')
