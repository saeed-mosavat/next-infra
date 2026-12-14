import { connection } from 'next/server'

export async function GET() {
  await connection()
  const origin = await fetch('http://origin:9000/catalog', {
    next: { tags: ['catalog'], revalidate: 300 },
  })
  if (!origin.ok) return new Response(null, { status: 502 })
  return Response.json(await origin.json())
}
