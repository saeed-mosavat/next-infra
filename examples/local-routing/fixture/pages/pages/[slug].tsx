import type { GetStaticPaths, GetStaticProps, InferGetStaticPropsType } from 'next'
import Link from 'next/link'
import { RoutingPrefetch } from '../../prefetch'

export const getStaticPaths: GetStaticPaths = async () => ({ paths: [], fallback: 'blocking' })

export const getStaticProps = (async ({ params }) => ({
  props: { release: process.env.NEXT_PUBLIC_ROUTING_RELEASE!, slug: String(params?.slug) },
})) satisfies GetStaticProps

export default function Pages({ release, slug }: InferGetStaticPropsType<typeof getStaticProps>) {
  return <main data-release={release} data-slug={slug} data-lazy-asset={`/_next/static/routing/${release}.js`}>
    <label>Unsaved draft <input name="draft" /></label>
    <h1>Pages {slug} on {release}</h1>
    <Link href={`/pages/${slug}-navigate`} prefetch={false}>Pages navigate</Link>
    <RoutingPrefetch key={slug} href={`/pages/${slug}-prefetch`} label="Pages prefetch" />
  </main>
}
