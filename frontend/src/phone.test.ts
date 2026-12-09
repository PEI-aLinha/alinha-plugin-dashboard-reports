import { describe, expect, it } from 'vitest'
import { formatPhone, telHref } from './phone'

describe('formatPhone', () => {
  it('groups a Portuguese number in threes, with or without the country code', () => {
    expect(formatPhone('+351210000101')).toBe('+351 210 000 101')
    expect(formatPhone('00351 210000101')).toBe('+351 210 000 101')
    expect(formatPhone('234000000')).toBe('234 000 000')
    expect(formatPhone('234-000.000')).toBe('234 000 000')
    expect(formatPhone('+351 210 000 101')).toBe('+351 210 000 101')
  })

  it('shows any other number as stored', () => {
    expect(formatPhone('+44 20 7946 0958')).toBe('+44 20 7946 0958')
    expect(formatPhone('234000000 ext. 12')).toBe('234000000 ext. 12')
  })
})

describe('telHref', () => {
  it('dials a Portuguese number with +351 and no separators', () => {
    expect(telHref('234 000 000')).toBe('tel:+351234000000')
    expect(telHref('+351 210 000 101')).toBe('tel:+351210000101')
    expect(telHref('00351210000101')).toBe('tel:+351210000101')
  })

  it('dials any other number without its separators', () => {
    expect(telHref('+44 20 7946 0958')).toBe('tel:+442079460958')
  })

  it('leaves out a trunk (0) and anything after the number', () => {
    expect(telHref('+44 (0)20 7946 0958')).toBe('tel:+442079460958')
    expect(telHref('234000000 ext. 12')).toBe('tel:+351234000000')
    expect(telHref('+351 210 000 101 (emergências)')).toBe('tel:+351210000101')
  })
})
