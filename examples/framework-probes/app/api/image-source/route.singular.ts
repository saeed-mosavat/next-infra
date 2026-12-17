export async function GET(request: Request) {
  const sourceUrl = new URL('/image', process.env.PROBE_ORIGIN)
  const variants = process.env.PROBE_IMAGE_VARIANTS === '1'
  if (variants) {
    const slug = new URL(request.url).searchParams.get('slug')
    if (slug === 'd03-release' && process.env.PROBE_RELEASE === 'release-b') {
      sourceUrl.searchParams.set('slug', slug + '-alternate')
    } else if (slug) sourceUrl.searchParams.set('slug', slug)
  }
  const source = await fetch(sourceUrl, { cache: 'no-store' })
  const headers = new Headers({ 'Content-Type': 'image/png' })
  if (variants) headers.set('Cache-Control', 'public, max-age=8')
  return new Response(source.body, { headers })
}
