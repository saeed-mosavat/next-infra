import Link from 'next/link'

export default async function AppNavigation({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  return <main><Link href={`/app-isr/${slug}`} prefetch>Open cached App output</Link></main>
}
