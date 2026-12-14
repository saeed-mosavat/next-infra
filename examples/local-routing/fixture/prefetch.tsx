'use client'

import Link from 'next/link'
import { useState } from 'react'

export function RoutingPrefetch({ href, label }: { href: string; label: string }) {
  const [visible, setVisible] = useState(false)
  const [chunkRelease, setChunkRelease] = useState<string>()

  async function loadReleaseChunk() {
    const { releaseMarker } = await import(/* webpackChunkName: "routing-lazy" */ './release-chunk')
    setChunkRelease(releaseMarker())
  }

  return <>
    {visible
      ? <Link href={href} prefetch={true}>{label}</Link>
      : <button type="button" onClick={() => setVisible(true)}>Show {label}</button>}
    <button type="button" onClick={loadReleaseChunk}>Load emitted release chunk</button>
    <output data-emitted-release={chunkRelease}>{chunkRelease}</output>
  </>
}
