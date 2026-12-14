import type { GetStaticPaths, GetStaticProps, InferGetStaticPropsType } from 'next'
import { lifetime, origin, render } from '../../fixture/origin'

export const getStaticPaths: GetStaticPaths = async () => ({
  paths: [{ params: { slug: 'seed' } }],
  fallback: 'blocking',
})

export const getStaticProps = (async ({ params }) => {
  const slug = String(params?.slug)
  const marker = render('pages', slug)
  const sample = await origin('pages', slug)
  return { props: { marker, ...sample }, revalidate: lifetime }
}) satisfies GetStaticProps

export default function Page(props: InferGetStaticPropsType<typeof getStaticProps>) {
  return <main data-marker={props.marker} data-revision={props.revision}>{props.count}</main>
}
