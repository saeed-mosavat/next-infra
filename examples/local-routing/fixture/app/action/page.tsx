import { setTimeout as sleep } from 'node:timers/promises'
import { increment } from '../../mutations'

export default function FormPage() {
  async function submit(data: FormData) {
    'use server'
    await increment('action')
    if (data.get('delay') === 'yes') await sleep(2000)
  }

  return <main data-release={process.env.NEXT_PUBLIC_ROUTING_RELEASE}>
    <form action={submit}>
      <label>Unsaved value <input name="draft" /></label>
      <label>Delay response <input type="checkbox" name="delay" value="yes" /></label>
      <button>Submit mutation</button>
    </form>
  </main>
}
