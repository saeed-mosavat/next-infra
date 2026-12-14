import { origin, render } from '../../../../fixture/origin'

export const dynamic = 'force-static'

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const marker = render('route', slug)
  const sample = await origin('route', slug, { next: { revalidate: 300 } })
  return Response.json({ marker, ...sample })
}
