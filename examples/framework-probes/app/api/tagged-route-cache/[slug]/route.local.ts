import { origin, priceTags, render } from '../../../../fixture/origin'

export const dynamic = 'force-static'

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const marker = render('tagged-route', slug)
  const sample = await origin('tagged-route', slug, { next: { tags: priceTags(slug), revalidate: 300 } })
  const payload = slug.startsWith('hybrid-') ? 'x'.repeat(96 * 1024) : undefined
  return Response.json({ marker, ...sample, payload })
}
