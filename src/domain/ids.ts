export function newId(): string {
  return crypto.randomUUID()
}

export function makeReceiptNumber(date = new Date()): string {
  const day = date.toLocaleDateString('sv-SE').replaceAll('-', '')
  const suffix = crypto.randomUUID().slice(0, 6).toUpperCase()
  return 'GC-' + day + '-' + suffix
}
