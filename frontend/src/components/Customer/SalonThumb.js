import React, { useState } from 'react';
import { Image, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemedStyles } from '../../theme/useTheme';
import { initialsOf, thumbSources } from '../../utils/salonMap';

// A salon's public photo, or its initials. A photo that fails gives way to the next one.
export default function SalonThumb({ name, photos, size = 56, radius = 14, style }) {
  const styles = useThemedStyles(makeStyles);
  const [failed, setFailed] = useState([]);
  const uri = thumbSources(photos, size * 2).find(source => !failed.includes(source));
  const shape = { width: size, height: size, borderRadius: radius };
  if (uri) {
    return (
      <Image key={uri} source={{ uri }} style={[styles.photo, shape, style]} accessible={false}
        onError={() => setFailed(previous => [...previous, uri])} />
    );
  }
  const initials = initialsOf(name);
  return (
    <View style={[styles.fallback, shape, style]}>
      {initials
        ? <Text style={[styles.initials, { fontSize: Math.round(size * 0.36) }]} allowFontScaling={false}>{initials}</Text>
        : <Ionicons name="storefront-outline" size={Math.round(size * 0.45)} color={styles.initials.color} />}
    </View>
  );
}

const makeStyles = ({ colors }) => ({
  photo: { backgroundColor: colors.cardDivider },
  fallback: { backgroundColor: colors.chrome, alignItems: 'center', justifyContent: 'center' },
  initials: { color: colors.onChrome, fontWeight: '700' },
});
