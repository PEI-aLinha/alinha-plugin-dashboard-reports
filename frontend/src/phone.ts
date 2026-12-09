const SEPARATORS = /[\s.()-]/g
const TRUNK = /\(0\)/g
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

/**
 * A `tel:` link that dials the number from anywhere: a 9-digit Portuguese number gets +351. Only the leading `+` and
 * the digits before anything else (an extension, a note) are dialled, and a trunk "(0)" is left out, so a number
 * shown as stored never becomes a different one.
 */
export function telHref(phone: string): string {
  const dialled = /^\+?\d+/.exec(phone.trim().replace(TRUNK, '').replace(SEPARATORS, ''))?.[0] ?? ''
  if (NATIONAL.test(dialled)) return `tel:+351${dialled}`
  const international = PORTUGUESE.exec(dialled)
  return `tel:${international ? `+351${international[1]}` : dialled}`
}
