import { forwarding } from '../../../forwarding'
import { counts, increment } from '../../../mutations'

export async function POST(request: Request) {
  await request.formData()
  await increment('ordinary')
  return Response.json({ ...await counts(), forwarding: forwarding(name => request.headers.get(name)) })
}
