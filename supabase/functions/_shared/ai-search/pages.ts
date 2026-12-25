/** Local event pages the function reads itself. Gemini never browses: it only gets the text of these. */
export interface Place {
  venue: string
  address: string
  city: string
  /** A neighbour's address the map service does know, when it doesn't know this one. */
  lookUp?: string
}
export interface EventPage {
  url: string
  /** Known places. One place = every event on the page is there. Several = matched on the venue name. */
  places?: Place[]
}

const detroit = (venue: string, address: string): Place => ({ venue, address, city: 'Detroit, MI' })

export const EVENT_PAGES: EventPage[] = [
  { url: 'https://dia.org/events', places: [detroit('Detroit Institute of Arts', '5200 Woodward Ave')] },
  {
    url: 'https://www.comedycastle.com/events',
    places: [{ venue: "Mark Ridley's Comedy Castle", address: '310 S Troy St', city: 'Royal Oak, MI' }],
  },
  { url: 'https://www.redfordtheatre.com/events/', places: [detroit('Redford Theatre', '17360 Lahser Rd')] },
  {
    url: 'https://www.detroithistorical.org/events',
    places: [detroit('Detroit Historical Museum', '5401 Woodward Ave'), detroit('Dossin Great Lakes Museum', '100 Strand Dr')],
  },
  { url: 'https://easternmarket.org/events/', places: [detroit('Eastern Market', '2934 Russell St')] },
  {
    url: 'https://downtowndetroit.org/events/',
    places: [
      { ...detroit('Beacon Park', '1901 Grand River Ave'), lookUp: '1900 Grand River Ave' },
      detroit('Campus Martius Park', '800 Woodward Ave'),
      detroit('Cadillac Square', '662 Woodward Ave'),
    ],
  },
]

export interface FetchedPage {
  url: string
  /** Visible text, what every claim is checked against. */
  text: string
  /** The same text with [n] after each link, for the model. */
  marked: string
  /** links[n] = the address behind [n]. */
  links: string[]
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', hellip: '…' }
const decode = (s: string) =>
  s.replace(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] !== '#') return NAMED[e.toLowerCase()] ?? all
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ' '
  })

export const stripMarks = (s: string) => s.replace(/\s*\[\d+\]/g, '')

export function readPage(url: string, html: string): FetchedPage {
  const links: string[] = []
  const body = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|head|template)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<a\b[^>]*?\shref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, inner: string) => {
      try {
        const u = new URL(decode(href), url)
        if (u.protocol !== 'https:' && u.protocol !== 'http:') return ` ${inner} `
        let i = links.indexOf(u.href)
        if (i < 0) i = links.push(u.href) - 1
        return ` ${inner} \u0001${i}\u0002 `
      } catch {
        return ` ${inner} `
      }
    })
  // Square brackets the page itself uses become round, so only our own marks look like [n].
  const plain = decode(body.replace(/<[^>]+>/g, ' ')).replace(/\[/g, '(').replace(/\]/g, ')')
  const tidy = (s: string) => s.replace(/\s+/g, ' ').trim()
  return {
    url,
    links,
    text: tidy(plain.replace(/\u0001\d+\u0002/g, ' ')),
    marked: tidy(plain.replace(/\u0001(\d+)\u0002/g, '[$1]')),
  }
}
