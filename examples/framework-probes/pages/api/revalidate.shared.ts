import type { NextApiRequest, NextApiResponse } from 'next'

export default async function invalidate(request: NextApiRequest, response: NextApiResponse) {
  const slug = request.query.slug
  if (request.method !== 'POST' || typeof slug !== 'string' || !/^[a-z0-9-]+$/.test(slug)) {
    return response.status(400).json({ completed: false })
  }

  try {
    await response.revalidate(`/pages-isr/${slug}`)
    return response.status(200).json({ completed: true })
  } catch {
    return response.status(503).json({ completed: false })
  }
}
