import { updateTag } from 'next/cache'
import { connection } from 'next/server'
import { origin, priceTags } from '../../../fixture/origin'

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  await connection()
  const { slug } = await params

  async function edit() {
    'use server'
    const tags = priceTags(slug)
    updateTag(tags[0])
    const result = await origin('fetch', slug, { next: { tags, revalidate: 300 } })
    console.log('PROBE ' + JSON.stringify({ event: 'action-read', slug, revision: result.revision, count: result.count }))
  }

  return <form action={edit}><button>Update price</button></form>
}
