import React, { useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemedStyles } from '../../theme/useTheme';
import { ActionButton } from '../ui/Controls';
import { ratingLabel } from '../../utils/recommendations';
import { salonCoordinates, salonAddress, sizedPhoto } from '../../utils/salonMap';
import SalonThumb from './SalonThumb';

export function PreviewPhotos({ photos, name, onOpen, height }) {
  const s = useThemedStyles(makeStyles);
  const [failed, setFailed] = useState([]);
  const available = photos.map(url => [sizedPhoto(url, 760, 460), url]
    .find(uri => !failed.includes(uri))).filter(Boolean);
  if (!available.length) return <View style={s.fallback}><SalonThumb name={name} size={56} /></View>;
  const tile = index => (
    <View style={s.tile}>
      <Image source={{ uri: available[index] }} resizeMode="cover" style={s.image}
        onError={() => setFailed(old => [...old, available[index]])} accessible={false} />
      {index === 2 && available.length > 3 && (
        <Text style={s.more}>+{available.length - 3}</Text>
      )}
    </View>
  );
  return (
    <Pressable style={({ pressed }) => [s.gallery, { height }, pressed && s.pressed]} onPress={onOpen} accessibilityRole="button"
      accessibilityLabel={`View photos of ${name || 'the salon'}`}>
      {tile(0)}
      {available.length > 1 && (
        <View style={s.side}>
          {tile(1)}
          {available.length > 2 && tile(2)}
        </View>
      )}
    </Pressable>
  );
}

// The draggable heading owns the photos and controls. Compact mode keeps the name there too.
export default function SalonPreview({ salon, photos = [], distance, onOpen, gallery }) {
  const s = useThemedStyles(makeStyles);
  const rating = ratingLabel(salon.avgRating, salon.ratingCount);
  const address = [salonAddress(salon), distance].filter(Boolean).join('  ·  ');
  return (
    <View style={s.preview}>
      <View style={s.line}>
        {!gallery && <SalonThumb name={salon.name} photos={photos} size={56} />}
        <View style={s.facts}>
          <View style={s.line}>
            {gallery && <Text accessibilityRole="header" style={s.name}>{salon.name || 'Salon'}</Text>}
            <View style={s.ratingGroup}>
              <Ionicons name="star" size={15} color={s.star.color} accessible={false} />
              <Text style={s.rating}>{rating}</Text>
            </View>
          </View>
          <View style={s.line}>
            <Ionicons name="location-outline" size={16} color={s.detail.color} accessible={false} />
            <Text style={[s.detail, s.location]} numberOfLines={2}>{address}</Text>
            {typeof salon.isOpen === 'boolean' && (
              <Text style={[s.badge, salon.isOpen ? s.open : s.closed]}>{salon.isOpen ? 'Open' : 'Closed'}</Text>
            )}
          </View>
          {!salonCoordinates(salon) && <Text style={s.detail}>This salon has no map position yet.</Text>}
        </View>
      </View>
      <ActionButton label="View salon details" icon="arrow-forward" onPress={onOpen} />
    </View>
  );
}

const makeStyles = ({ colors: c, typography: t, spacing: p, radius }) => ({
  preview: { paddingHorizontal: p.lg, paddingBottom: p.lg, gap: p.md },
  fallback: { alignItems: 'center', justifyContent: 'center', minHeight: 68 },
  pressed: { opacity: 0.85 },
  name: { ...t.heading, color: c.onCard, flexGrow: 1, flexShrink: 1, flexBasis: 156 },
  ratingGroup: { flexDirection: 'row', alignItems: 'center', gap: p.xs, flexShrink: 1 },
  star: { color: c.goldOnCard },
  location: { flex: 1 },
  gallery: { flexDirection: 'row', gap: p.xs },
  side: { flex: 0.5, gap: p.xs },
  tile: { flex: 1, borderRadius: radius.md, overflow: 'hidden', backgroundColor: c.chrome },
  image: { width: '100%', height: '100%' },
  more: { ...t.label, color: c.onPhoto, backgroundColor: c.photoShade,
    position: 'absolute', bottom: p.xs, right: p.xs, paddingHorizontal: p.sm, borderRadius: radius.sm },
  facts: { flex: 1, gap: p.xs },
  line: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: p.sm },
  rating: { ...t.caption, fontWeight: '700', color: c.onCard, flexShrink: 1 },
  detail: { ...t.caption, color: c.onCardMuted },
  badge: { ...t.caption, paddingHorizontal: p.sm, paddingVertical: 2, borderRadius: radius.pill },
  open: { backgroundColor: c.success, color: c.onSuccess },
  closed: { backgroundColor: c.error, color: c.onError },
});
