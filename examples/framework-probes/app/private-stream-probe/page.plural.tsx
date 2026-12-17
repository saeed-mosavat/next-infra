import { Suspense } from 'react'
import { cacheLife } from 'next/cache'
import { cookies } from 'next/headers'
import { privacyMarker } from '../../fixture/privacy'

async function PrivateContent() {
  'use cache: private'
  cacheLife({ stale: 60, revalidate: 300, expire: 600 })
  const viewer = (await cookies()).get('viewer')
  return <main data-marker={privacyMarker(viewer?.value)} />
}

export default function Page() {
  return <Suspense fallback={<p>Loading private data</p>}><PrivateContent /></Suspense>
}
