import { describe, expect, test } from 'bun:test'
import { addDays, dayChips, dayKey, filterEvents } from './events'
import { askedFor, closestEvents, ideaUrl, milesFrom, placeIdeas } from './fallback'
import { TYPE_CHIPS, type AppEvent, type EventType } from './types'

const now = new Date(2026, 11, 24, 12, 0)
const at = (days: number, h = 19) => new Date(2026, 11, 24 + days, h, 0).toISOString()
const ev = (o: Partial<AppEvent>): AppEvent => ({
  id: 'x', title: 't', starts_at: at(0), ends_at: null, all_day: false, venue: null, address: null, city: null,
  lat: null, lng: null, price_text: null, is_free: false, categories: [], age_note: null, source_name: 's',
  source_url: 'https://e', fetched_at: '2026-12-24T10:00:00Z', ...o,
})
const set = (...t: EventType[]) => new Set<EventType>(t)
const seasonalToday = ev({ id: 'st', categories: ['seasonal'] })
const freeSat = ev({ id: 'fs', starts_at: at(2), is_free: true })
const kidsFar = ev({ id: 'kf', categories: ['kids'] })
const barToday = ev({ id: 'bar', categories: ['music', '21+'] })

test('every day and every combination of filters has something to show, even with no events at all', () => {
  const days = dayChips(now).map((d) => d.key)
  for (const events of [[], [seasonalToday, freeSat, barToday]]) {
    for (let mask = 0; mask < 2 ** TYPE_CHIPS.length; mask++) {
      const types = new Set(TYPE_CHIPS.filter((_, i) => mask & (1 << i)).map((t) => t.key))
      expect(placeIdeas(types).length).toBeGreaterThan(0)
      for (const day of days) {
        if (!events.length || filterEvents(events, day, types).length) continue
        expect(closestEvents(events, events, day, types, now).flatMap((s) => s.data).length).toBeGreaterThan(0)
      }
    }
  }
})

describe('closest events', () => {
  test('same kind on another day, plus other things that day', () => {
    const s = closestEvents([seasonalToday, freeSat], [seasonalToday, freeSat], dayKey(now), set('free'), now)
    expect(s.map((x) => [x.title, x.data.map((e) => e.id)])).toEqual([
      ['Free, on other days', ['fs']],
      ['Also today', ['st']],
    ])
  })
  test('a farther exact match comes before another day', () => {
    const s = closestEvents([seasonalToday], [seasonalToday, kidsFar], dayKey(now), set('kids'), now)
    expect(s[0].title).toBe('Kids, a little farther away')
  })
  test('an empty day falls back to what is soonest', () => {
    const s = closestEvents([seasonalToday, freeSat], [seasonalToday, freeSat], dayKey(addDays(now, 5)), set(), now)
    expect(s).toHaveLength(1)
    expect(s[0]).toMatchObject({ title: 'Coming up next' })
    expect(s[0].data.map((e) => e.id)).toEqual(['st', 'fs'])
  })
  test('kids never falls back to 21+', () => {
    expect(closestEvents([barToday], [barToday], dayKey(now), set('kids'), now)).toEqual([])
    expect(placeIdeas(set('kids', '21+')).map((i) => i.label)).not.toContain('Breweries')
  })
  test('no event is listed twice', () => {
    const both = ev({ id: 'm', categories: ['music'] })
    const ids = closestEvents([both], [both], dayKey(now), set('music', 'free'), now).flatMap((s) => s.data.map((e) => e.id))
    expect(ids).toEqual(['m'])
  })
})

test('labels, distance and map links', () => {
  expect(askedFor(dayKey(now), set('free', 'kids'), now)).toBe('Kids + Free · Today')
  expect(milesFrom({ lat: 42.3314, lng: -83.0458 }, ev({ lat: 42.2808, lng: -83.743 }))).toBeCloseTo(35.8, 0)
  expect(milesFrom({ lat: 1, lng: 1 }, ev({}))).toBe(Infinity)
  const [idea] = placeIdeas(set())
  expect(ideaUrl(idea, { lat: 42.123, lng: -83.456, label: 'Near you' })).toEndWith('query=movie%20theaters%20near%20me')
  expect(ideaUrl(idea, { lat: 1, lng: 1, label: 'Detroit, Michigan' })).toContain('near%20Detroit%2C%20Michigan')
})
