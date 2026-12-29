import React, { useState } from 'react';
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { bk, press } from '../../constants/bookingTheme';
import { ratingLabel } from '../../utils/recommendations';
import { initialsOf, salonPlace, sizedPhoto } from '../../utils/salonMap';

// One salon in the Explore list: its photo first, then only what helps to choose.
export default function SalonCard({ salon, photos = [], distance, onPress, saved, saving, onSave }) {
  const [failed, setFailed] = useState([]);
  const name = salon.name || 'Salon';
  const rating = ratingLabel(salon.avgRating, salon.ratingCount);
  const state = salon.isOpen ? 'Open' : 'Closed';
  const uri = photos.flatMap(url => [sizedPhoto(url, 800, 420), url]).find(url => !failed.includes(url));
  return (
    <View style={styles.card}>
      <Pressable style={press(styles.body)} onPress={onPress} accessibilityRole="button"
        accessibilityLabel={[name, salonPlace(salon), rating, state, distance].filter(Boolean).join(', ')}>
        <View style={styles.photo}>
          <Text style={styles.initials} allowFontScaling={false}>{initialsOf(name)}</Text>
          {!!uri && <Image source={{ uri }} style={styles.image} resizeMode="cover" accessible={false}
            onError={() => setFailed(previous => [...previous, uri])} />}
          <Text style={[styles.state, salon.isOpen ? styles.open : styles.closed]}>{state}</Text>
        </View>
        <View style={styles.text}>
          <View style={styles.line}>
            <Text style={styles.name} numberOfLines={1}>{name}</Text>
            <Ionicons name="star" size={13} color={bk.c.gold} />
            <Text style={styles.rating}>{rating}</Text>
          </View>
          <Text style={styles.detail} numberOfLines={1}>{[salonPlace(salon), distance].filter(Boolean).join(' · ')}</Text>
        </View>
      </Pressable>
      <Pressable style={press(styles.heart)} onPress={onSave} disabled={saving} hitSlop={6} accessibilityRole="button"
        accessibilityState={{ busy: !!saving }}
        accessibilityLabel={`${saved ? 'Remove from favourites' : 'Save to favourites'}: ${name}`}>
        {saving ? <ActivityIndicator size="small" color={bk.c.gold} />
          : <Ionicons name={saved ? 'heart' : 'heart-outline'} size={17} color={saved ? bk.c.danger : bk.c.text} />}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { ...bk.card, marginHorizontal: bk.spacing.xl, marginBottom: bk.spacing.xl },
  body: { borderRadius: bk.radius.md, overflow: 'hidden' },
  photo: { height: 100, alignItems: 'center', justifyContent: 'center', backgroundColor: bk.c.raised },
  initials: { ...bk.title, color: bk.c.goldSoft },
  image: { position: 'absolute', width: '100%', height: '100%' },
  state: { ...bk.muted, position: 'absolute', left: bk.spacing.sm, bottom: bk.spacing.sm, paddingHorizontal: bk.spacing.sm,
    paddingVertical: 2, borderRadius: bk.radius.pill, overflow: 'hidden', fontSize: 11 },
  open: { color: bk.c.onSuccess, backgroundColor: bk.c.success },
  closed: { color: bk.c.onError, backgroundColor: bk.c.error },
  text: { paddingHorizontal: bk.spacing.md, paddingVertical: bk.spacing.sm },
  line: { flexDirection: 'row', alignItems: 'center', gap: bk.spacing.xs },
  name: { ...bk.label, flex: 1, fontSize: 14, lineHeight: 19 },
  rating: { ...bk.muted, fontSize: 12, color: bk.c.text },
  detail: { ...bk.muted, fontSize: 11, lineHeight: 16 },
  heart: { position: 'absolute', top: 6, right: 6, width: 34, height: 34, borderRadius: bk.radius.pill,
    alignItems: 'center', justifyContent: 'center', backgroundColor: bk.c.surface },
});
