import Link from 'next/link'
import { RoutingPrefetch } from '../../../prefetch'

export default async function Flight({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const release = process.env.NEXT_PUBLIC_ROUTING_RELEASE
  return <main data-release={release} data-slug={slug} data-lazy-asset={`/_next/static/routing/${release}.js`}>
    <label>Unsaved draft <input name="draft" /></label>
    <h1>Flight {slug} on {release}</h1>
    <Link href={`/flight/${slug}-navigate`} prefetch={false}>Flight navigate</Link>
    <RoutingPrefetch key={slug} href={`/flight/${slug}-prefetch`} label="Flight prefetch" />
  </main>
}
