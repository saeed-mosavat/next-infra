import type { NextApiRequest, NextApiResponse } from 'next'
import { counts } from '../../mutations'

export default async function handler(_request: NextApiRequest, response: NextApiResponse) {
  response.json(await counts())
}
