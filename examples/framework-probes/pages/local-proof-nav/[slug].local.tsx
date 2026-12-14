import type { GetServerSideProps, InferGetServerSidePropsType } from 'next'
import Link from 'next/link'

export const getServerSideProps = (async ({ params }) => ({
  props: { slug: String(params?.slug) },
})) satisfies GetServerSideProps

export default function PagesNavigation({ slug }: InferGetServerSidePropsType<typeof getServerSideProps>) {
  return <main><Link href={`/pages-isr/${slug}`}>Open cached Pages output</Link></main>
}
