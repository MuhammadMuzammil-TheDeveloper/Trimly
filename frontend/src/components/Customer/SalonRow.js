import React from 'react';
import { Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemedStyles } from '../../theme/useTheme';
import { ratingLabel } from '../../utils/recommendations';
import { salonPlace } from '../../utils/salonMap';
import SalonThumb from './SalonThumb';

// Darker than the palette's success and error colours, which are too faint for small text.
export const OPEN = '#2F6B4B';
export const CLOSED = '#A23B33';

// One salon in a list of results.
export default function SalonRow({ salon, photos, distance, onPress }) {
  const styles = useThemedStyles(makeStyles);
  const name = salon.name || 'Salon';
  const rating = ratingLabel(salon.avgRating, salon.ratingCount);
  const state = salon.isOpen ? 'Open' : 'Closed';
  return (
    <Pressable style={({ pressed }) => [styles.row, pressed && styles.pressed]} onPress={onPress} accessibilityRole="button"
      accessibilityLabel={[name, salonPlace(salon), rating, state, distance].filter(Boolean).join(', ')}>
      <SalonThumb name={name} photos={photos} size={60} />
      <View style={styles.text}>
        <Text style={styles.name} numberOfLines={1}>{name}</Text>
        <Text style={styles.detail} numberOfLines={1}>{salonPlace(salon)}</Text>
        <View style={styles.facts}>
          <Ionicons name="star" size={13} color={styles.star.color} />
          <Text style={styles.detail}>{rating}</Text>
          <Text style={[styles.state, { color: salon.isOpen ? OPEN : CLOSED }]}>{state}</Text>
          {!!distance && <Text style={styles.detail}>{distance}</Text>}
        </View>
      </View>
      <Ionicons name="chevron-forward" size={18} color={styles.detail.color} />
    </Pressable>
  );
}

const makeStyles = ({ colors }) => ({
  star: { color: colors.goldOnCard },
  row: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingHorizontal: 20, paddingVertical: 11, minHeight: 84 },
  pressed: { backgroundColor: colors.cardDivider },
  text: { flex: 1, gap: 3 },
  name: { fontSize: 16, fontWeight: '700', color: colors.onCard },
  detail: { fontSize: 13, color: colors.onCardMuted, flexShrink: 1 },
  facts: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 7, rowGap: 2 },
  state: { fontSize: 13, fontWeight: '700' },
});
