# Lazy Day

Events near you, nothing else. Expo (React Native + TypeScript) app, Supabase backend.
Accuracy is the point: events without a confirmed date, with conflicting dates, that the source page doesn't back up, or that are duplicates never reach the app.

## Setup

1. `bun install`
2. Copy `.env.example` to `.env` and fill it in.
   - `SUPABASE_URL`, `SUPABASE_ANON_KEY` are read by the app (via `app.config.ts`).
   - `GEMINI_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are server-only and never enter the app bundle. The app reads only from Supabase and never calls an AI.
3. Create a Supabase project, then:
   ```sh
   supabase link --project-ref <ref>
   supabase db push                                   # runs supabase/migrations/*
   supabase secrets set GEMINI_API_KEY=<key>
   supabase functions deploy fetch-events --no-verify-jwt --use-api
   ```
4. Schedule it: edit `supabase/schedule.sql` (project ref + service role key) and run it in the SQL editor. It calls the function once a day. Run it once by hand first:
   `curl -X POST https://<ref>.supabase.co/functions/v1/fetch-events -H "Authorization: Bearer <service role key>" -d '{"force":true}'`
5. `bunx expo start`, then open in Expo Go (iOS or Android).

Regions to keep fresh default to Detroit at 50 mi. Override with the function secret `FETCH_REGIONS='[{"lat":42.33,"lng":-83.04,"radiusMiles":50,"label":"Detroit, MI","timezone":"America/Detroit"}]'`. `timezone` steers date handling (it defaults to America/New_York).

## Commands

| | |
|---|---|
| `bun test` | unit tests: normalization, de-dupe, accuracy rules, ai-search JSON validation and drop rules (made-up page), iCal, robots.txt, app filters |
| `bun run typecheck` | `tsc --noEmit` |
| `bun scripts/run-fetcher.ts [lat lng miles]` | dry run of the whole pipeline, no DB writes. Defaults to Detroit, 15 mi. Prints kept vs dropped with a reason per event. Set `GEMINI_API_KEY` to include ai-search |

## Sources

1. **`ai-search`** (default). The function reads a fixed list of local event pages itself (`ai-search/pages.ts`, robots.txt checked) and asks Gemini to pick the events out of each page's text. Gemini does not browse: a free key has no web search. Everything below is enforced in code after it answers, not only in the prompt:
   - The title and the quoted date must stand close together on the page, and the quote must state the date (`date_not_on_page`).
   - Time, price, age limit and "free" are kept only if the page says so next to that event; otherwise they stay unknown (date-only card, "Price: see details").
   - The event's link is a number picked from the page's own links, so it can't be made up.
   - Recurring listings with no specific date are dropped (`recurring_no_date`); invalid items are dropped (`invalid_ai_output`).
   - Coordinates come from the US Census geocoder, on an address from our list or one shown next to the event; anything else is dropped (`no_location`).
   - The shared rules then apply: 30-day window, conflicting dates, radius, de-dupe.
   - Every dropped event is logged with a reason (console, and `ai_search_runs.dropped_log`). A page that fails is logged and doesn't stop the others.
   - To add a page: put its URL (and street address, if all its events are in one place) in `EVENT_PAGES`. The page must allow bots and have its events in the plain HTML.
2. **Local-calendar adapters** (`supabase/functions/_shared/adapters/`): official iCal/RSS/JSON feeds. One working example (City of Livonia iCal). They only get a `get(url)` that checks robots.txt first.
3. **Ticketmaster** is kept but **disabled by default**. Enable with `ENABLE_TICKETMASTER=true` plus `TICKETMASTER_API_KEY`.

### Caching

Runs are keyed by a rounded location grid (0.1°, about 7 miles) plus radius: `ai:<lat>:<lng>:<radius>`, stored in `ai_search_runs`. A key that ran within 22 hours is skipped (`{"force":true}` overrides). The 6-hour cron and visits to the app refresh it. A failed run isn't cached, so the next invocation retries.

### Cost

Nothing: one question to Gemini per page, once a day, on a free Google key. The key is shared with another app in the same Supabase project (the function also finds the secret under its hand-typed name `gemini api key (...)`). Free limits count per model, so Lazy Day asks `gemini-3.5-flash-lite` first and the other app `gemini-3.8-flash`; each uses the other only as a backup. On the free tier Google may use what is sent to improve its products; only public event pages are sent.

## Accuracy rules (`supabase/functions/_shared/rules.ts`)

- Dropped: no confirmed start, start outside the next 30 days, conflicting date fields, cancelled/postponed, recurring iCal events (not expanded), no `source_url`, outside radius, plus the ai-search reasons above.
- De-dupe on normalized title + venue + start date. The more complete duplicate wins; ties go to earlier-listed sources (official adapters before ai-search).
- Never filled in: missing time → `all_day = true`, card shows **See details**. Missing price → `null`, card shows "Price: see details".
- Ended events are deleted every run. With no `ends_at`, an all-day event ends after its day and a timed one 3 hours after it starts. Events an adapter or Ticketmaster stops listing are pruned after a clean fetch; for ai-search that means every page was read.

## Adding a local calendar

1. Find an official iCal/RSS/JSON feed. Never scrape a site whose robots.txt disallows it.
2. Copy `supabase/functions/_shared/adapters/livonia.ts`, set the feed, area center and `coverage`.
3. Register it in `adapters/index.ts`.

## Known limits

- ai-search only covers the listed pages, all in and around Detroit. The app still sends taste hints with a refresh; the function ignores them.
- Day grouping in the app uses the phone's time zone.
