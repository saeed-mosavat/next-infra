import type { GetStaticProps, InferGetStaticPropsType } from 'next'
import { privacyMarker } from '../fixture/privacy'

export const getStaticProps = (async ({ previewData }) => {
  const identity = typeof previewData === 'object' && previewData && 'identity' in previewData
    ? previewData.identity : undefined
  return { props: { marker: privacyMarker(identity) }, revalidate: 300 }
}) satisfies GetStaticProps

export default function PreviewProbe({ marker }: InferGetStaticPropsType<typeof getStaticProps>) {
  return <main data-proof-marker={marker}>Pages preview privacy fixture</main>
}
