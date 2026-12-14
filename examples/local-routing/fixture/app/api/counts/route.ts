import { counts } from '../../../mutations'

export async function GET() {
  return Response.json(await counts())
}
