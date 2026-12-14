import Link from 'next/link'

const release = process.env.NEXT_PUBLIC_ROUTING_RELEASE

export default function Home() {
  return <main data-release={release} data-lazy-asset={`/_next/static/routing/${release}.js`}>
    <h1>Release {release}</h1>
    <Link href="/pages/home">Pages Router</Link>
  </main>
}
