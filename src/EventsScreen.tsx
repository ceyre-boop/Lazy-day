import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, RefreshControl, ScrollView, SectionList, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Chip } from './components/Chip'
import { EventCard } from './components/EventCard'
import { PlaceIdeas } from './components/PlaceIdeas'
import { cleanTitle, dayChips, dayHeader, dayKey, filterEvents, groupByDay, updatedLabel } from './lib/events'
import { askedFor, closestEvents, milesFrom } from './lib/fallback'
import type { Place } from './lib/location'
import { supabase, supabaseConfigured, triggerRefresh } from './lib/supabase'
import { dismiss, emptyTaste, like, loadTaste, opened, pickedForYou, saveTaste, searchHints, unlike, type Taste } from './lib/taste'
import { DEFAULT_RADIUS, RADIUS_OPTIONS, TYPE_CHIPS, type AppEvent, type EventType } from './lib/types'
import { fonts, usePalette } from './theme'

const MAX_RADIUS = Math.max(...RADIUS_OPTIONS)

interface Props {
  place: Place
  radius: number
  onRadius: (r: number) => void
  onChangePlace: () => void
}

export function EventsScreen({ place, radius, onRadius, onChangePlace }: Props) {
  const c = usePalette()
  // Everything within the widest radius, so a narrower choice always has something to fall back on.
  const [events, setEvents] = useState<AppEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [day, setDay] = useState<string | null>(null)
  const [types, setTypes] = useState<Set<EventType>>(new Set())
  const now = useMemo(() => new Date(), [events])
  const [taste, setTaste] = useState<Taste>(emptyTaste())
  const [savedOnly, setSavedOnly] = useState(false)
  const [tasteReady, setTasteReady] = useState(false)
  useEffect(() => {
    loadTaste().then((t) => {
      setTaste(t)
      setTasteReady(true)
    })
  }, [])
  const learn = (fn: (t: Taste) => Taste) =>
    setTaste((prev) => {
      const next = fn(prev)
      saveTaste(next)
      return next
    })

  const load = useCallback(async () => {
    if (!supabaseConfigured) {
      setError('Supabase is not configured. Set SUPABASE_URL and SUPABASE_ANON_KEY in .env and restart.')
      return
    }
    const { data, error: err } = await supabase.rpc('events_near', { user_lat: place.lat, user_lng: place.lng, radius_mi: MAX_RADIUS })
    if (err) setError(err.message)
    else {
      setError(null)
      setEvents(((data ?? []) as AppEvent[]).map((e) => ({ ...e, title: cleanTitle(e.title) })))
    }
  }, [place.lat, place.lng])

  useEffect(() => {
    setLoading(true)
    load().finally(() => setLoading(false))
  }, [load])

  // On every visit, ask the backend to refresh if stale, telling it what you like so the search can aim at it.
  // Sent once taste has loaded; the backend runs at most one search a day however often this fires.
  const hintsRef = useRef(searchHints(taste))
  hintsRef.current = searchHints(taste)
  useEffect(() => {
    if (!tasteReady) return
    let timers: ReturnType<typeof setTimeout>[] = []
    triggerRefresh(hintsRef.current).then((status) => {
      if (status === 'started') timers = [setTimeout(() => load(), 45_000), setTimeout(() => load(), 120_000)]
    })
    return () => timers.forEach(clearTimeout)
  }, [load, tasteReady])

  const onRefresh = async () => {
    setRefreshing(true)
    await load()
    setRefreshing(false)
  }

  const toggle = (t: EventType) =>
    setTypes((prev) => {
      const next = new Set(prev)
      if (next.has(t)) next.delete(t)
      else next.add(t)
      return next
    })

  const wide = useMemo(() => events.filter((e) => !taste.dismissed.includes(e.id)), [events, taste.dismissed])
  const visible = useMemo(() => (radius >= MAX_RADIUS ? wide : wide.filter((e) => milesFrom(place, e) <= radius)), [wide, radius, place])
  const forYou = useMemo(() => (savedOnly ? [] : pickedForYou(taste, filterEvents(visible, day, types))), [taste, visible, day, types, savedOnly])
  const sections = useMemo(() => {
    const base = savedOnly ? Object.values(taste.liked).filter((e) => new Date(e.starts_at) >= now) : filterEvents(visible, day, types)
    const days = groupByDay(base, now)
    return forYou.length ? [{ key: 'foryou', title: 'Picked for you', data: forYou }, ...days] : days
  }, [visible, day, types, now, forYou, savedOnly, taste.liked])
  // Nothing matches exactly: say so, and show the closest things instead of an empty page.
  const noMatch = sections.length === 0
  const shown = useMemo(
    () => (noMatch ? (savedOnly ? closestEvents(visible, wide, null, new Set(), now) : closestEvents(visible, wide, day, types, now)) : sections),
    [noMatch, savedOnly, visible, wide, day, types, now, sections],
  )
  const asked = askedFor(day, types, now)
  const emptyNote = savedOnly
    ? 'Nothing saved yet. Tap the heart on events you like and the app will learn what to show you.'
    : `Nothing listed${asked ? ` for ${asked}` : ''} within ${radius} mi.${shown.length ? ' Here’s what’s closest.' : ''}`
  const chips = useMemo(() => dayChips(now), [now])

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: c.bg }]} edges={['top']}>
      <View style={styles.header}>
        <Text style={[styles.h1, { color: c.text }]}>Lazy Day</Text>
        <View style={styles.placeRow}>
          <Text onPress={onChangePlace} style={[styles.place, { color: c.accent }]} numberOfLines={1}>
            {place.label} ✎
          </Text>
          <View style={styles.radii}>
            {RADIUS_OPTIONS.map((r) => (
              <Text
                key={r}
                onPress={() => onRadius(r)}
                style={[styles.radius, { color: r === radius ? c.onAccent : c.muted, backgroundColor: r === radius ? c.accent : 'transparent' }]}
              >
                {r} mi
              </Text>
            ))}
          </View>
        </View>
      </View>

      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {chips.map((d) => (
            <Chip key={d.label} label={d.label} selected={day === d.key} onPress={() => setDay(d.key)} />
          ))}
        </ScrollView>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          <Chip label={`♥ Saved${Object.keys(taste.liked).length ? ` (${Object.keys(taste.liked).length})` : ''}`} selected={savedOnly} onPress={() => setSavedOnly((v) => !v)} />
          {TYPE_CHIPS.map((t) => (
            <Chip key={t.key} label={t.label} selected={types.has(t.key)} onPress={() => toggle(t.key)} />
          ))}
        </ScrollView>
      </View>

      {loading ? (
        <ActivityIndicator style={{ marginTop: 40 }} color={c.accent} />
      ) : error ? (
        <ScrollView contentContainerStyle={styles.list}>
          <Text style={[styles.empty, { color: c.muted }]}>{error}</Text>
          <PlaceIdeas place={place} types={types} />
        </ScrollView>
      ) : (
        <SectionList
          sections={shown}
          keyExtractor={(e, i) => e.id + i}
          renderItem={({ item, section }) => (
            <EventCard
              event={item}
              day={section.key.startsWith('closest') ? dayHeader(dayKey(new Date(item.starts_at)), now) : undefined}
              saved={Boolean(taste.liked[item.id])}
              onLike={() => learn((t) => (t.liked[item.id] ? unlike(t, item) : like(t, item)))}
              onDismiss={() => learn((t) => dismiss(t, item))}
              onOpen={() => learn((t) => opened(t, item))}
            />
          )}
          renderSectionHeader={({ section }) => (
            <Text style={[styles.dayHeader, { color: c.text, backgroundColor: c.bg }]}>{section.title}</Text>
          )}
          stickySectionHeadersEnabled
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.accent} colors={[c.accent]} />}
          ListHeaderComponent={noMatch ? <Text style={[styles.note, { color: c.muted }]}>{emptyNote}</Text> : undefined}
          ListFooterComponent={
            <>
              {noMatch ? <PlaceIdeas place={place} types={savedOnly ? new Set() : types} /> : null}
              {events.length ? <Text style={[styles.footer, { color: c.muted }]}>{updatedLabel(events)}</Text> : null}
            </>
          }
        />
      )}
    </SafeAreaView>
  )
}

export { DEFAULT_RADIUS }

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8 },
  h1: { fontFamily: fonts.heading, fontSize: 30 },
  placeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 },
  place: { fontFamily: fonts.bodyBold, fontSize: 15, flexShrink: 1, marginRight: 8 },
  radii: { flexDirection: 'row' },
  radius: { fontFamily: fonts.bodyBold, fontSize: 12, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, overflow: 'hidden' },
  chipRow: { paddingHorizontal: 16, paddingVertical: 4 },
  list: { paddingHorizontal: 16, paddingBottom: 32, flexGrow: 1 },
  dayHeader: { fontFamily: fonts.heading, fontSize: 20, paddingTop: 12, paddingBottom: 6 },
  empty: { fontFamily: fonts.body, fontSize: 16, textAlign: 'center', marginTop: 48, paddingHorizontal: 24 },
  note: { fontFamily: fonts.body, fontSize: 16, marginTop: 12 },
  footer: { fontFamily: fonts.body, fontSize: 13, textAlign: 'center', marginTop: 16 },
})
