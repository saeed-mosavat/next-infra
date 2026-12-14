import { cookies } from 'next/headers'
import { privacyMarker } from '../../fixture/privacy'

export default async function PersonalProbe() {
  const identity = (await cookies()).get('proof-user')?.value
  return <main data-proof-marker={privacyMarker(identity)}>App privacy fixture</main>
}
