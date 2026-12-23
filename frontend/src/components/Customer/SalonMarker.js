import React, { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Colors from '../../constants/Colors';
import SalonThumb from './SalonThumb';

// A nameplate on the map: the salon's photo and name. Several salons in one place share a
// plate with their count; zoomed out, the plate is only the photo.
function SalonMarker({ group, named, selected = false, photos }) {
  const [first] = group.salons;
  const count = group.salons.length;
  const name = first.name || 'Salon';
  const size = selected ? 46 : 38;
  return (
    <View style={styles.anchor} accessible accessibilityRole="button" accessibilityState={{ selected }}
      accessibilityLabel={count > 1 ? `${count} salons here, starting with ${name}` : `${name} on the map`}>
      <View style={[styles.plate, selected && styles.plateSelected]}>
        <View>
          <SalonThumb name={name} photos={photos} size={size} radius={size / 2} style={selected ? styles.ring : undefined} />
          {count > 1 && !named && (
            <View style={styles.count}>
              <Text style={styles.countText} allowFontScaling={false}>{count > 99 ? '99+' : count}</Text>
            </View>
          )}
        </View>
        {(named || selected) && (
          <Text style={[styles.name, selected && styles.nameSelected]} numberOfLines={1} maxFontSizeMultiplier={1.15}>
            {count > 1 ? `${count} salons` : name}
          </Text>
        )}
      </View>
      <View style={[styles.point, selected && styles.pointSelected]} />
    </View>
  );
}

export default memo(SalonMarker);

const styles = StyleSheet.create({
  anchor: { alignItems: 'center', paddingHorizontal: 5, paddingTop: 5, paddingBottom: 2 },
  plate: { flexDirection: 'row', alignItems: 'center', padding: 3, borderRadius: 30, backgroundColor: Colors.surface,
    elevation: 4, shadowColor: Colors.black, shadowOpacity: 0.18, shadowRadius: 4, shadowOffset: { width: 0, height: 2 } },
  plateSelected: { backgroundColor: Colors.primary },
  ring: { borderWidth: 2, borderColor: Colors.accent },
  name: { maxWidth: 98, marginLeft: 7, marginRight: 9, fontSize: 13, fontWeight: '700', color: Colors.text },
  nameSelected: { maxWidth: 150, fontSize: 14, color: Colors.textLight },
  point: { width: 10, height: 10, marginTop: -6, borderRadius: 2, backgroundColor: Colors.surface, elevation: 4,
    transform: [{ rotate: '45deg' }] },
  pointSelected: { backgroundColor: Colors.primary },
  count: { position: 'absolute', right: -5, top: -5, minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: 10,
    alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary },
  countText: { color: Colors.accent, fontSize: 12, fontWeight: '700' },
});
