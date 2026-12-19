import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Colors from '../../constants/Colors';
import { ratingLabel } from '../../utils/recommendations';
import { salonCoordinates, salonPlace } from '../../utils/salonMap';
import SalonThumb from './SalonThumb';
import { CLOSED, OPEN } from './SalonRow';

// The salon chosen on the map. Its name and favourite control are in the sheet's heading.
export default function SalonPreview({ salon, photos, distance, onOpen }) {
  const place = salonPlace(salon);
  const address = salon.address && salon.address !== place ? salon.address : '';
  return (
    <View style={styles.preview}>
      <View style={styles.top}>
        <SalonThumb name={salon.name} photos={photos} size={96} radius={18} />
        <View style={styles.facts}>
          <View style={styles.line}>
            <Ionicons name="star" size={15} color={Colors.secondary} />
            <Text style={styles.rating}>{ratingLabel(salon.avgRating, salon.ratingCount)}</Text>
          </View>
          <Text style={styles.place} numberOfLines={1}>{place}</Text>
          {!!address && <Text style={styles.detail} numberOfLines={2}>{address}</Text>}
          <View style={styles.line}>
            <Text style={[styles.state, { color: salon.isOpen ? OPEN : CLOSED }]}>{salon.isOpen ? 'Open' : 'Closed'}</Text>
            {!!distance && <Text style={styles.detail}>{distance}</Text>}
          </View>
        </View>
      </View>
      {!salonCoordinates(salon) && <Text style={styles.detail}>This salon has no map position yet.</Text>}
      <Pressable style={({ pressed }) => [styles.button, pressed && styles.pressed]} onPress={onOpen} accessibilityRole="button">
        <Text style={styles.buttonText}>View salon details</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  preview: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 18, gap: 14 },
  top: { flexDirection: 'row', gap: 15 },
  facts: { flex: 1, gap: 4, justifyContent: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 8, rowGap: 2 },
  rating: { fontSize: 14, fontWeight: '700', color: Colors.text },
  place: { fontSize: 14, color: Colors.text },
  detail: { fontSize: 13, lineHeight: 18, color: Colors.textSecondary },
  state: { fontSize: 14, fontWeight: '700' },
  button: { minHeight: 52, paddingHorizontal: 18, paddingVertical: 14, borderRadius: 16, alignItems: 'center',
    justifyContent: 'center', backgroundColor: Colors.primary },
  pressed: { opacity: 0.85 },
  buttonText: { fontSize: 16, fontWeight: '700', color: Colors.accent },
});
