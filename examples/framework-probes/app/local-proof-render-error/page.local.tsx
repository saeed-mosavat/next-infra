import { connection } from 'next/server'

export default async function RenderErrorProbe() {
  await connection()
  throw new Error('Deliberate local fixture render error')
}
