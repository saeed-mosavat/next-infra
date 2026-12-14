export function forwarding(get: (name: string) => string | string[] | null | undefined) {
  return Object.fromEntries([
    'forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-port', 'x-forwarded-proto', 'x-forwarded-ssl',
  ].map(name => [name, get(name) ?? null]))
}
