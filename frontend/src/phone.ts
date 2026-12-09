const SEPARATORS = /[\s.()-]/g
const NATIONAL = /^\d{9}$/
const PORTUGUESE = /^(?:\+|00)351(\d{9})$/

const groups = (nine: string) => `${nine.slice(0, 3)} ${nine.slice(3, 6)} ${nine.slice(6)}`

/**
 * A phone number as people read it: a Portuguese number in groups of three ("234 000 000", "+351 210 000 101").
 * Anything else (a foreign number, an extension) is shown as stored.
 */
export function formatPhone(phone: string): string {
  const digits = phone.trim().replace(SEPARATORS, '')
  if (NATIONAL.test(digits)) return groups(digits)
  const international = PORTUGUESE.exec(digits)
  return international ? `+351 ${groups(international[1])}` : phone.trim()
}

/** A `tel:` link that dials the number from anywhere: a 9-digit Portuguese number gets +351, separators go. */
export function telHref(phone: string): string {
  const digits = phone.trim().replace(SEPARATORS, '')
  if (NATIONAL.test(digits)) return `tel:+351${digits}`
  const international = PORTUGUESE.exec(digits)
  return `tel:${international ? `+351${international[1]}` : digits}`
}
