import { revalidatePath, revalidateTag } from 'next/cache'
import { priceTags } from '../../../fixture/origin'

export async function POST(request: Request) {
  const url = new URL(request.url)
  const slug = url.searchParams.get('slug') ?? ''
  if (!/^[a-z0-9-]+$/.test(slug)) return Response.json({ dispatched: false }, { status: 400 })
  const operation = url.searchParams.get('operation')
  const [price, catalog] = priceTags(slug)

  switch (operation) {
    case 'path': revalidatePath(`/app-isr/${slug}`); break
    case 'route-path': revalidatePath(`/api/tagged-route-cache/${slug}`); break
    case 'soft-path': revalidatePath('/stream-probe'); break
    case 'max': revalidateTag(price, 'max'); break
    case 'catalog-max': revalidateTag(catalog, 'max'); break
    case 'expire': revalidateTag(price, { expire: 0 }); break
    default: return Response.json({ dispatched: false }, { status: 400 })
  }

  return Response.json({ dispatched: true })
}
