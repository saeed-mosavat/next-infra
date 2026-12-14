export async function GET() {
  const source = await fetch(new URL('/image', process.env.PROBE_ORIGIN), { cache: 'no-store' })
  return new Response(source.body, { headers: { 'Content-Type': 'image/png' } })
}
