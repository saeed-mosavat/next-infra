import type { GetServerSideProps, InferGetServerSidePropsType } from 'next'
import { privacyMarker } from '../fixture/privacy'

export const getServerSideProps = (async ({ req, res }) => {
  res.setHeader('Cache-Control', 'private, no-store')
  return { props: { marker: privacyMarker(req.cookies['proof-user']) } }
}) satisfies GetServerSideProps

export default function SsrProbe({ marker }: InferGetServerSidePropsType<typeof getServerSideProps>) {
  return <main data-proof-marker={marker}>Pages SSR privacy fixture</main>
}
