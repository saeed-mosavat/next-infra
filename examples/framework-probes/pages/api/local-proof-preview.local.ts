import type { NextApiRequest, NextApiResponse } from 'next'
import { privacyMarker } from '../../fixture/privacy'

export default function preview(request: NextApiRequest, response: NextApiResponse) {
  const identity = request.cookies['proof-user']
  if (request.method !== 'POST' || privacyMarker(identity) === 'anonymous-proof') {
    return response.status(400).end()
  }
  response.setHeader('Cache-Control', 'private, no-store')
  response.setPreviewData({ identity })
  return response.status(204).end()
}
