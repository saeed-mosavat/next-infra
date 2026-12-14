import { connection } from 'next/server'
import { origin, priceTags, render } from '../../../fixture/origin'

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  await connection()
  const { slug } = await params
  const marker = render('fetch', slug)
  const sample = await origin('fetch', slug, slug.startsWith('no-store') ? { cache: 'no-store' } : {
    next: { tags: priceTags(slug), revalidate: 300 },
  })
  return <main data-marker={marker} data-revision={sample.revision} data-count={sample.count} />
}
