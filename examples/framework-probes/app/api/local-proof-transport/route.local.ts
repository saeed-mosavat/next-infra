export async function GET(request: Request) {
  const url = new URL(request.url)
  if (url.searchParams.get('redirect') === '1') {
    return new Response(null, {
      status: 307,
      headers: { Location: '/api/local-proof-transport?arrived=1' },
    })
  }

  const names = [
    'cookie', 'origin', 'host', 'forwarded', 'x-forwarded-for',
    'x-forwarded-host', 'x-forwarded-port', 'x-forwarded-proto',
  ]
  const headers = Object.fromEntries(names.map((name) => [name, request.headers.get(name)]))
  return Response.json(headers, {
    headers: {
      'Cache-Control': 'private, no-store',
      'Set-Cookie': 'next-infra-proof=seen; Path=/; HttpOnly; SameSite=Lax',
    },
  })
}
