import { Suspense } from 'react'
import { cacheLife, cacheTag } from 'next/cache'
import { connection } from 'next/server'
import { origin, priceTags, render } from '../../fixture/origin'
import { lifetime, normalLifetime } from './lifetime'

async function local(slug: string) {
  'use cache'
  cacheLife(slug.startsWith('short-') ? lifetime : normalLifetime)
  cacheTag(...priceTags(slug))
  return { ...await origin('default', slug), marker: render('default', slug) }
}

async function remote(slug: string) {
  'use cache: remote'
  cacheLife(slug.startsWith('short-') ? lifetime : normalLifetime)
  cacheTag(...priceTags(slug))
  return { ...await origin('remote', slug), marker: render('remote', slug) }
}

async function Stream({ query }: { query: Promise<{ slug?: string; kind?: string }> }) {
  await connection()
  const { slug = 'default', kind } = await query
  const value = kind === 'remote' ? await remote(slug) : await local(slug)
  return <main data-marker={value.marker} data-revision={value.revision} data-count={value.count} />
}

export default function Page({ searchParams }: { searchParams: Promise<{ slug?: string; kind?: string }> }) {
  return <Suspense fallback={<p>Loading</p>}><Stream query={searchParams} /></Suspense>
}
