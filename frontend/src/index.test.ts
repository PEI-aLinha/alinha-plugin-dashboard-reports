import { describe, expect, it } from 'vitest'
import plugin from './index'

const areas = ['client', 'consultant', 'portfolio'] as const

/** alinha#209: an entry without a permission would open to every role. */
describe('plugin entries', () => {
  it('names the permission of every page', () => {
    const unguarded = areas.flatMap((area) => (plugin.routes[area] ?? []).filter((r) => !r.handle?.resource))

    expect(unguarded).toEqual([])
  })

  it('shows each menu entry with the same permission as its page', () => {
    for (const entry of plugin.nav ?? []) {
      const route = (plugin.routes[entry.area] ?? []).find((r) => r.path === entry.path)

      expect(entry.resource, entry.label).toBeTruthy()
      expect([entry.resource, entry.action ?? 'read'], entry.label).toEqual([
        route?.handle?.resource,
        route?.handle?.action ?? 'read',
      ])
    }
  })
})
