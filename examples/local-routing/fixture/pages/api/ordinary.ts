import type { NextApiRequest, NextApiResponse } from 'next'
import { forwarding } from '../../forwarding'
import { counts, increment } from '../../mutations'

export default async function handler(request: NextApiRequest, response: NextApiResponse) {
  if (request.method !== 'POST') return response.status(405).end()
  await increment('ordinary')
  response.json({ ...await counts(), forwarding: forwarding(name => request.headers[name]) })
}
