import { Suspense } from 'react'
import { headers } from 'next/headers'
import { connection } from 'next/server'
import { origin, render } from '../../fixture/origin'

async function PublicContent() {
  'use cache: remote'
  await origin('remote', 'dynamic-hole')
  return <main data-marker={render('remote', 'dynamic-hole')} />
}

async function PublicSlot() {
  await connection()
  return <PublicContent />
}

async function DynamicHole() {
  await connection()
  const token = (await headers()).get('x-probe-hole')
  return <aside data-hole={token === 'reader-a' || token === 'reader-b' ? token : 'anonymous'} />
}

export default function Page() {
  return (
    <>
      <Suspense fallback={<p>Loading public data</p>}><PublicSlot /></Suspense>
      <Suspense fallback={<p>Loading request data</p>}><DynamicHole /></Suspense>
    </>
  )
}
