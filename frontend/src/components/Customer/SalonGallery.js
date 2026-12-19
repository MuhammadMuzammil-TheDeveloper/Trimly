import React, { useState } from 'react';
import { FlatList, Image, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Colors from '../../constants/Colors';
import { initialsOf, sizedPhoto } from '../../utils/salonMap';

// The salon's public photos, swiped sideways. A photo that cannot be loaded is left out,
// and a salon without photos shows its initials.
export default function SalonGallery({ name, photos }) {
  const { width, height } = useWindowDimensions();
  const [failed, setFailed] = useState([]);
  const [at, setAt] = useState(0);
  const tall = Math.round(Math.min(width * 0.78, height * 0.42));
  const fail = source => setFailed(previous => [...previous, source]);
  const pages = (photos || []).map(photo =>
    [sizedPhoto(photo, Math.min(1200, width * 2), Math.min(1200, width * 2) * (tall / width)), photo]
      .find(source => !failed.includes(source))).filter(Boolean);

  if (!pages.length) {
    return (
      <View style={[styles.empty, { height: Math.round(tall * 0.7) }]}>
        {initialsOf(name)
          ? <Text style={styles.initials} allowFontScaling={false} accessible={false}>{initialsOf(name)}</Text>
          : <Ionicons name="storefront-outline" size={44} color={Colors.accent} />}
        <Text style={styles.emptyText}>No photos yet</Text>
      </View>
    );
  }
  const page = Math.min(at, pages.length - 1);
  return (
    <View style={{ height: tall, backgroundColor: Colors.surfaceSecondary }}>
      <FlatList data={pages} horizontal pagingEnabled showsHorizontalScrollIndicator={false} keyExtractor={source => source}
        initialNumToRender={1} windowSize={3} getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
        onMomentumScrollEnd={event => setAt(Math.round(event.nativeEvent.contentOffset.x / width))}
        renderItem={({ item, index }) => (
          <Image source={{ uri: item }} style={{ width, height: tall }} resizeMode="cover" accessible accessibilityRole="image"
            accessibilityLabel={`Photo ${index + 1} of ${pages.length} of ${name || 'the salon'}`} onError={() => fail(item)} />
        )} />
      {pages.length > 1 && (
        <View style={styles.count} pointerEvents="none">
          <Text style={styles.countText} maxFontSizeMultiplier={1.3}>{page + 1} of {pages.length}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: 'center', justifyContent: 'center', paddingTop: 24, backgroundColor: Colors.primary },
  initials: { fontSize: 60, fontWeight: '700', fontFamily: 'serif', color: Colors.accent },
  emptyText: { marginTop: 4, fontSize: 13, color: Colors.textLight },
  count: { position: 'absolute', right: 16, bottom: 36, paddingHorizontal: 11, paddingVertical: 5, borderRadius: 14,
    backgroundColor: 'rgba(23,21,19,0.78)' },
  countText: { fontSize: 13, fontWeight: '600', color: Colors.textLight },
});
