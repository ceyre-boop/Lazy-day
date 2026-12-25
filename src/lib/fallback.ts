import { dayHeader, filterEvents } from './events'
import type { Place } from './location'
import { TYPE_CHIPS, type AppEvent, type EventType } from './types'

/** Straight-line miles, same formula as miles_between in the database. */
export function milesFrom(p: { lat: number; lng: number }, e: AppEvent): number {
  if (e.lat == null || e.lng == null) return Infinity
  const rad = Math.PI / 180
  const h =
    Math.sin(((e.lat - p.lat) * rad) / 2) ** 2 +
    Math.cos(p.lat * rad) * Math.cos(e.lat * rad) * Math.sin(((e.lng - p.lng) * rad) / 2) ** 2
  return 2 * 3958.8 * Math.asin(Math.min(1, Math.sqrt(h)))
}

const bySoonest = (a: AppEvent, b: AppEvent) => a.starts_at.localeCompare(b.starts_at)
const typeNames = (types: Set<EventType>) => TYPE_CHIPS.filter((t) => types.has(t.key)).map((t) => t.label)

/** What was asked for, in words: "Free + Music · Tomorrow". */
export function askedFor(day: string | null, types: Set<EventType>, now: Date): string {
  return [typeNames(types).join(' + '), day ? dayHeader(day, now) : ''].filter(Boolean).join(' · ')
}

export interface FallbackSection {
  key: string
  title: string
  data: AppEvent[]
}

/**
 * When nothing matches exactly, the closest real events, each section titled with what is different about it:
 * the same kind farther away or on another day, then other things that same day, then simply whatever is soonest.
 */
export function closestEvents(
  nearby: AppEvent[],
  wide: AppEvent[],
  day: string | null,
  types: Set<EventType>,
  now: Date,
  limit = 6,
): FallbackSection[] {
  // Someone asking for kids' things should not be offered a 21+ night instead.
  const ok = (e: AppEvent) => !types.has('kids') || types.has('21+') || !e.categories.includes('21+')
  const near = nearby.filter(ok)
  const far = wide.filter(ok)
  const anyType = (events: AppEvent[]) => events.filter((e) => [...types].some((t) => filterEvents([e], null, new Set([t])).length))
  const names = typeNames(types)
  const all = names.join(' + ')
  const none = new Set<EventType>()
  const header = day ? dayHeader(day, now) : ''
  const dayPhrase = header === 'Today' || header === 'Tomorrow' ? header.toLowerCase() : `on ${header}`

  const firstWithEvents = (options: [string, AppEvent[]][]) => options.find(([, data]) => data.length)
  const sameKind = firstWithEvents([
    [`${all || 'More'}, a little farther away`, filterEvents(far, day, types)],
    ...((types.size
      ? [
          [`${all}, on other days`, filterEvents(near, null, types)],
          [`${all}, other days and farther away`, filterEvents(far, null, types)],
          [names.join(' or '), anyType(filterEvents(near, day, none))],
          [`${names.join(' or ')}, on other days`, anyType(near)],
        ]
      : []) as [string, AppEvent[]][]),
  ])
  const sameDay = day && types.size
    ? firstWithEvents([
        [`Also ${dayPhrase}`, filterEvents(near, day, none)],
        [`Also ${dayPhrase}, a little farther away`, filterEvents(far, day, none)],
      ])
    : undefined
  const soonest = firstWithEvents([
    ['Coming up next', near],
    ['Coming up next, a little farther away', far],
  ])

  const seen = new Set<string>()
  const sections: FallbackSection[] = []
  for (const pick of sameKind || sameDay ? [sameKind, sameDay] : [soonest]) {
    if (!pick) continue
    const data = [...pick[1]].sort(bySoonest).filter((e) => !seen.has(e.id)).slice(0, limit)
    data.forEach((e) => seen.add(e.id))
    if (data.length) sections.push({ key: `closest${sections.length}`, title: pick[0], data })
  }
  return sections
}

export interface Idea {
  label: string
  search: string
}

/** Kinds of places, not events: nothing here claims to be open or free on a given day. */
const IDEAS: Record<EventType | 'any', Idea[]> = {
  any: [
    { label: 'Movie theaters', search: 'movie theaters' },
    { label: 'Parks and trails', search: 'parks and trails' },
    { label: 'Museums', search: 'museums' },
    { label: 'Bowling', search: 'bowling' },
  ],
  kids: [
    { label: 'Playgrounds', search: 'playgrounds' },
    { label: 'Indoor play places', search: 'indoor play places for kids' },
    { label: 'Children’s museums', search: 'childrens museums' },
  ],
  free: [
    { label: 'Parks and trails', search: 'parks and trails' },
    { label: 'Public libraries', search: 'public libraries' },
    { label: 'Scenic lookouts', search: 'scenic lookouts' },
  ],
  music: [
    { label: 'Live music spots', search: 'live music venues' },
    { label: 'Karaoke', search: 'karaoke' },
    { label: 'Record stores', search: 'record stores' },
  ],
  sports: [
    { label: 'Ice skating', search: 'ice skating rinks' },
    { label: 'Bowling', search: 'bowling' },
    { label: 'Places to watch the game', search: 'sports bars and grills' },
  ],
  shows: [
    { label: 'Movie theaters', search: 'movie theaters' },
    { label: 'Theaters', search: 'performing arts theaters' },
    { label: 'Comedy clubs', search: 'comedy clubs' },
  ],
  seasonal: [
    { label: 'Holiday lights', search: 'holiday light displays' },
    { label: 'Ice skating', search: 'ice skating rinks' },
    { label: 'Hot chocolate', search: 'hot chocolate cafes' },
  ],
  '21+': [
    { label: 'Breweries', search: 'breweries' },
    { label: 'Cocktail bars', search: 'cocktail bars' },
    { label: 'Casinos', search: 'casinos' },
  ],
}

/** Never empty, whatever the filters: these need no events and no connection to our server. */
export function placeIdeas(types: Set<EventType>, limit = 4): Idea[] {
  const lists = types.size ? [...types].map((t) => IDEAS[t]) : [IDEAS.any]
  const picked: Idea[] = []
  for (let i = 0; i < 4; i++) {
    for (const list of lists) if (list[i] && !picked.some((p) => p.search === list[i].search)) picked.push(list[i])
  }
  // Kids picked together with 21+: keep it to places kids can go.
  const safe = types.has('kids') ? picked.filter((p) => !IDEAS['21+'].includes(p)) : picked
  return safe.slice(0, limit)
}

/** Google Maps search link. With a shared location we say "near me" and never put coordinates in the link. */
export function ideaUrl(idea: Idea, place: Place): string {
  const where = place.label === 'Near you' ? 'near me' : `near ${place.label}`
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${idea.search} ${where}`)}`
}
