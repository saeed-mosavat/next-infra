import { Suspense } from 'react'
import { connection } from 'next/server'
import { origin } from '../../fixture/origin'

async function StreamedSample({ slug }: { slug: string }) {
  const sample = await origin('stream', slug, { cache: 'no-store' })
  return <p data-origin-complete={`${slug}/${sample.revision}`}>Origin revision {sample.revision}</p>
}

export default async function StreamProbe({ searchParams }: { searchParams: Promise<{ slug?: string }> }) {
  await connection()
  const { slug = 'stream' } = await searchParams
  return (
    <main>
      <Suspense fallback={<p data-stream-shell="pending">Waiting for the origin</p>}>
        <StreamedSample slug={slug} />
      </Suspense>
    </main>
  )
}
