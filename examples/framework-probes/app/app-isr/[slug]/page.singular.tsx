import { origin, priceTags, release, render } from '../../../fixture/origin'

export async function generateStaticParams() {
  return [{ slug: 'seed' }]
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const marker = render('app', slug)
  const sample = await origin('app', slug, { next: { tags: priceTags(slug), revalidate: 300 } })
  return <main data-marker={marker} data-revision={sample.revision}>
    {slug === 'd03-release' && release === 'release-b' ? <output>{sample.count}</output> : sample.count}
  </main>
}
