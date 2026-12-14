import type { GetStaticPaths, GetStaticProps, InferGetStaticPropsType } from 'next'
import { useRouter } from 'next/router'
import { getStaticProps as getSample } from '../pages-isr/[slug].shared'

export const getStaticPaths: GetStaticPaths = async () => ({ paths: [], fallback: true })

export const getStaticProps = (async (context) => ({
  ...await getSample(context), revalidate: 2,
})) satisfies GetStaticProps

export default function ExpiringProbe(props: InferGetStaticPropsType<typeof getStaticProps>) {
  const { isFallback } = useRouter()
  if (isFallback) return <main data-proof-fallback="true">Loading the fixture</main>
  return <main data-marker={props.marker} data-revision={props.revision}>{props.count}</main>
}
