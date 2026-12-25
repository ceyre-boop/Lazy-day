import type { Candidate } from '../types.ts'
import { cleanText } from '../normalize.ts'
import { localToUtcIso } from '../tz.ts'
import type { AiEvent } from './schema.ts'
import { validateAiEvent } from './schema.ts'

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const MONTH_FULL = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

const squash = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase()

/**
 * Letters and digits only, Unicode-folded. Pages use non-breaking spaces, curly quotes and stray markup,
 * so a faithful copy of the visible text rarely matches byte for byte.
 * The date itself is still checked separately in both the quote and the page.
 */
export const loose = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/** Does `text` state the date `iso` (YYYY-MM-DD) in a common written form? Year is optional. */
export function dateAppearsIn(text: string, iso: string): boolean {
  const [y, m, d] = iso.split('-').map(Number)
  const t = squash(text)
  const day = `0?${d}(?:st|nd|rd|th)?`
  const mi = m - 1
  const mon = `(?:${MONTH_FULL[mi]}|${MONTHS[mi]}(?:t)?\\.?)`
  const patterns = [
    `\\b${y}-0?${m}-0?${d}\\b`,
    `\\b${mon}\\s+${day}\\b`,
    `\\b${day}\\s+(?:of\\s+)?${mon}\\b`,
    `\\b0?${m}/0?${d}(?:/(?:${y}|${String(y).slice(2)}))?\\b`,
    `\\b0?${m}-0?${d}-(?:${y}|${String(y).slice(2)})\\b`,
  ]
  return patterns.some((p) => new RegExp(p).test(t))
}

/** Does `text` state the 24h time `hhmm` ("19:30") as 7:30 pm / 19:30? */
export function timeAppearsIn(text: string, hhmm: string): boolean {
  const [H, M] = hhmm.split(':').map(Number)
  const t = squash(text)
  const h12 = H % 12 === 0 ? 12 : H % 12
  const mer = H >= 12 ? 'p' : 'a'
  const mm = String(M).padStart(2, '0')
  const twelve =
    M === 0
      ? `\\b${h12}(?::00)?\\s*${mer}\\.?m\\b\\.?`
      : `\\b${h12}:${mm}\\s*${mer}\\.?m\\b\\.?`
  const twentyFour = `\\b${String(H).padStart(2, '0')}:${mm}\\b`
  if (new RegExp(`${twelve}|${twentyFour}`).test(t)) return true
  // "2:00 - 3:00pm": the start shares the end's am/pm, as long as it comes before it on the clock.
  const range = new RegExp(`\\b${h12}${M === 0 ? '(?::00)?' : `:${mm}`}\\s*[-–—]\\s*(\\d{1,2})(?::(\\d{2}))?\\s*${mer}\\.?m\\b`, 'g')
  return [...t.matchAll(range)].some((m) => (Number(m[1]) % 12) * 60 + Number(m[2] ?? 0) > (H % 12) * 60 + M)
}

/** Every place `needle` starts in `hay`. */
function positions(hay: string, needle: string): number[] {
  const out: number[] = []
  if (needle) for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) out.push(i)
  return out
}

const MAX_GAP = 300 // letters and digits between an event's title and its date

/**
 * The stretch of page around one event: where its title and its date stand closest together. A listing page
 * holds many events, so a date, time or price from elsewhere on it proves nothing about this one.
 * Null when the title or the evidence isn't on the page, or they are too far apart.
 */
export function excerptFor(page: string, title: string, evidence: string): string | null {
  let s = ''
  const at: number[] = [] // letter in s -> its place in page
  for (let i = 0; i < page.length; i++) {
    for (const c of loose(page[i])) {
      s += c
      at.push(i)
    }
  }
  const t = loose(title)
  const e = loose(evidence)
  let best: { gap: number; from: number; to: number } | null = null
  const dates = positions(s, e)
  for (const a of positions(s, t)) {
    for (const b of dates) {
      const gap = Math.max(0, a < b ? b - (a + t.length) : a - (b + e.length))
      if (gap <= MAX_GAP && (!best || gap < best.gap)) best = { gap, from: Math.min(a, b), to: Math.max(a + t.length, b + e.length) }
    }
  }
  return best && page.slice(at[best.from], at[best.to - 1] + 1 + 200)
}

function priceOnPage(price: string, text: string): boolean {
  const t = squash(text)
  const nums = price.match(/\d+(?:\.\d+)?/g)
  if (!nums) return t.includes(squash(price))
  return nums.every((n) => t.includes(n))
}

function ageOnPage(note: string, text: string): string | null {
  const m = note.match(/(\d{2})\s*(\+|and over|and up|and older|& over)/i)
  if (!m) return null
  const n = m[1]
  return new RegExp(`\\b${n}\\s*(\\+|and over|and up|and older|& over|years)`, 'i').test(text) ? `${n}+` : null
}

export interface VerifyOptions {
  timezone: string
  /** Visible text of the page the items were read from. */
  pageText: string
  /** Addresses we know ourselves. Any other address must stand on the page next to the event. */
  knownAddresses?: string[]
  /** Street address -> coordinates. Injected so tests and Deno share the logic. */
  geocode: (address: string) => Promise<{ lat: number; lng: number } | null>
}

function placeholder(raw: unknown, reason: string, detail: string, title?: string | null): Candidate {
  const o = (typeof raw === 'object' && raw ? raw : {}) as Record<string, unknown>
  return {
    sourceName: 'ai-search',
    sourceId: `invalid:${Math.abs(hash(JSON.stringify(raw ?? null)))}`,
    title: title ?? (typeof o.title === 'string' ? o.title : '(untitled)'),
    startsAt: null,
    endsAt: null,
    allDay: false,
    timezone: null,
    venue: null,
    address: null,
    city: null,
    lat: null,
    lng: null,
    priceText: null,
    isFree: false,
    categories: [],
    ageNote: null,
    sourceUrl: typeof o.source_url === 'string' ? o.source_url : null,
    dateClaims: [],
    skip: reason as Candidate['skip'],
    skipDetail: detail,
  }
}

function hash(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0
  return h
}

/**
 * Turn the model's items into Candidates. Anything the page does not back up becomes a Candidate with
 * `skip` set, so it flows through the same drop log as every other source. Window, date-conflict and
 * de-dupe rules still run afterward in runRules.
 */
export async function verifyAiEvents(items: unknown[], o: VerifyOptions): Promise<Candidate[]> {
  const out: Candidate[] = []
  for (const raw of items) {
    const v = validateAiEvent(raw)
    if (!v.ok) {
      out.push(placeholder(raw, 'invalid_ai_output', v.reason))
      continue
    }
    out.push(await verifyOne(v.event, raw, o))
  }
  return out
}

async function verifyOne(e: AiEvent, raw: unknown, o: VerifyOptions): Promise<Candidate> {
  const fail = (reason: Candidate['skip'], detail: string) => placeholder(raw, reason!, detail, e.title)

  if (!e.start_date) {
    return fail(e.recurring ? 'recurring_no_date' : 'no_confirmed_start', e.recurring ? 'recurring listing without a specific date' : 'no start date')
  }

  if (!dateAppearsIn(e.date_evidence, e.start_date)) return fail('date_not_on_page', `date_evidence does not state ${e.start_date}`)
  const near = excerptFor(o.pageText, e.title, e.date_evidence)
  if (!near) return fail('date_not_on_page', `the page does not show this title next to "${e.date_evidence.slice(0, 120)}"`)

  // Time, price, age and free are kept only when the page states them next to this event. Otherwise they stay unknown.
  const time = e.start_time && timeAppearsIn(near, e.start_time) ? e.start_time : null
  const endTime = time && e.end_time && timeAppearsIn(near, e.end_time) ? e.end_time : null
  const priceText = e.price_text && priceOnPage(e.price_text, near) ? e.price_text : null
  const isFree = e.is_free === true && /\bfree\b/i.test(near) && (priceText === null || /free/i.test(priceText))
  const ageNote = e.age_note ? ageOnPage(e.age_note, near) : null
  const categories = e.categories.filter((c) => (c === '21+' ? ageNote === '21+' : c === 'free' ? isFree : true))

  // Location: only a street address the Census geocoder knows, never coordinates from the model.
  const addressOk = e.address && (o.knownAddresses?.includes(e.address) || loose(near).includes(loose(e.address)))
  const g = addressOk ? await o.geocode([e.address, e.city].filter(Boolean).join(', ')) : null
  if (!g) return fail('no_location', 'could not locate the venue (no geocodable address)')

  const endDate = e.end_date ?? e.start_date
  return {
    sourceName: 'ai-search',
    // One listing page can hold several events at the same moment, so the title is part of the id.
    sourceId: `${e.source_url}#${e.start_date}${time ?? ''}#${loose(e.title).slice(0, 60)}`,
    title: cleanText(e.title) ?? '',
    startsAt: localToUtcIso(e.start_date, time, o.timezone),
    // An end is recorded only when the page states an end time; no end time is ever invented.
    endsAt: endTime ? localToUtcIso(endDate, endTime, o.timezone) : null,
    allDay: time === null,
    timezone: o.timezone,
    venue: e.venue,
    address: e.address,
    city: e.city,
    lat: g.lat,
    lng: g.lng,
    priceText: isFree ? 'Free' : priceText,
    isFree,
    categories,
    ageNote,
    sourceUrl: e.source_url,
    dateClaims: [e.start_date],
  }
}
