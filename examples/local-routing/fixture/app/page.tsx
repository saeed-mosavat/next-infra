import Link from 'next/link'
import { RoutingPrefetch } from '../prefetch'

const release = process.env.NEXT_PUBLIC_ROUTING_RELEASE

export default function Home() {
  return <main data-release={release} data-lazy-asset={`/_next/static/routing/${release}.js`}>
    <h1>Release {release}</h1>
    <Link href="/flight/navigate" prefetch={false}>Flight navigate</Link>
    <Link href="/action" prefetch={false}>Action form</Link>
    <RoutingPrefetch href="/flight/prefetch" label="Flight prefetch" />
  </main>
}
