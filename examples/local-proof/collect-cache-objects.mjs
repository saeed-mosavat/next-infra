if (!process.env.LOCAL_PROOF_NAMESPACE || !process.env.REDIS_URL || !process.env.LOCAL_PROOF_S3_URL) {
  throw new Error('Set the cache namespace, metadata endpoint and runtime object endpoint before cleanup')
}

const { default: LocalProofHandler } = await import('../framework-probes/handlers/local-proof/handler.cjs')
try {
  const count = await new LocalProofHandler().collectObjects()
  console.log(JSON.stringify({ deleted: count }))
} finally {
  LocalProofHandler.close()
}
