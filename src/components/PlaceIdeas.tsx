import { Linking, StyleSheet, Text, View } from 'react-native'
import { ideaUrl, placeIdeas } from '../lib/fallback'
import type { Place } from '../lib/location'
import type { EventType } from '../lib/types'
import { fonts, usePalette } from '../theme'
import { Chip } from './Chip'

/** Places to go that don't depend on an event being listed. */
export function PlaceIdeas({ place, types }: { place: Place; types: Set<EventType> }) {
  const c = usePalette()
  return (
    <View style={styles.box}>
      <Text style={[styles.title, { color: c.text }]}>Or just go somewhere</Text>
      <Text style={[styles.note, { color: c.muted }]}>Opens Google Maps. Check the hours before you leave.</Text>
      <View style={styles.row}>
        {placeIdeas(types).map((i) => (
          <Chip key={i.search} label={i.label} selected={false} onPress={() => Linking.openURL(ideaUrl(i, place))} />
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  box: { marginTop: 16 },
  title: { fontFamily: fonts.heading, fontSize: 20 },
  note: { fontFamily: fonts.body, fontSize: 14, marginTop: 2, marginBottom: 10 },
  row: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 },
})
