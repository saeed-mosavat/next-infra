export function privacyMarker(value: unknown) {
  return typeof value === 'string' && /^person-[ab]-[0-9a-f-]{36}$/.test(value)
    ? `private-synthetic-proof-${value}`
    : 'anonymous-proof'
}
