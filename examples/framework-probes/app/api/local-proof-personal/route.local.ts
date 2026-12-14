import type { NextRequest } from 'next/server'
import { privacyMarker } from '../../../fixture/privacy'

export function GET(request: NextRequest) {
  const marker = privacyMarker(request.cookies.get('proof-user')?.value)
  return Response.json({ marker }, { headers: { 'Cache-Control': 'private, no-store' } })
}
