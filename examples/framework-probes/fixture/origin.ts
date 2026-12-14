export type Sample = { revision: number; count: number }
export const release = process.env.PROBE_RELEASE ?? 'release-a'
export const lifetime = 300

export async function origin(family: string, slug: string, options?: RequestInit): Promise<Sample> {
  const url = new URL('/sample', process.env.PROBE_ORIGIN)
  url.searchParams.set('family', family)
  url.searchParams.set('slug', slug)
  const response = await fetch(url, options)
  if (!response.ok) throw new Error('Probe origin rejected the render')
  return response.json()
}

export const priceTags = (slug: string) => [`price:${slug}`, `catalog:${slug}`]

export function render(family: string, slug: string) {
  const marker = `${release}/${family}/${slug}/${crypto.randomUUID()}`
  console.log('PROBE ' + JSON.stringify({ event: 'render', family, slug, marker }))
  return marker
}
