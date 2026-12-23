import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as MapLibreGL from '@maplibre/maplibre-react-native';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';

import Colors from '../../constants/Colors';
import { pinText, pointFromMapEvent, toPoint } from '../../utils/salonApplication';

const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const KARACHI = [67.0011, 24.8607]; // [lng, lat]; only where the camera starts, never a chosen pin

// Tap to place or move a pin, then confirm. Location is requested only on tap.
export default function PinPickerModal({ visible, initial, onConfirm, onClose }) {
  const [style, setStyle] = useState(null);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState(initial || null);
  const [notice, setNotice] = useState('');
  const camera = useRef(null);

  useEffect(() => { if (visible) { setDraft(initial || null); setNotice(''); } }, [visible]);

  useEffect(() => {
    if (!visible || style) return undefined;
    let live = true;
    setFailed(false);
    fetch(MAP_STYLE_URL)
      .then(response => { if (!response.ok) throw new Error('style'); return response.json(); })
      // Symbol layers need glyphs that are unavailable, as on the Explore map.
      .then(json => { if (live) setStyle({ ...json, layers: json.layers.filter(layer => layer.type !== 'symbol') }); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [visible, style]);

  const place = event => {
    const point = pointFromMapEvent(event);
    if (point) { setDraft(point); setNotice(''); }
  };

  const useCurrent = async () => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setNotice('Location is off. Tap the map to place the pin by hand instead.');
        return;
      }
      const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const point = toPoint(coords.longitude, coords.latitude);
      if (!point) throw new Error('bad fix');
      setDraft(point);
      camera.current?.easeTo({ center: point.coordinates, zoom: 16, duration: 500 });
    } catch {
      setNotice('Your location could not be read. Tap the map to place the pin by hand.');
    }
  };

  const markers = draft ? { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {},
    geometry: draft }] } : null;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.fill}>
        <View style={styles.bar}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close map" style={styles.icon}>
            <Ionicons name="close" size={24} color={Colors.primary} />
          </Pressable>
          <Text style={styles.title}>Pin your salon</Text>
          <View style={styles.icon} />
        </View>

        <View style={styles.mapBox}>
          {style && (
            <MapLibreGL.Map style={StyleSheet.absoluteFill} mapStyle={style} logo={false} compass={false}
              onPress={place}>
              <MapLibreGL.Camera ref={camera}
                initialViewState={{ center: initial ? initial.coordinates : KARACHI, zoom: initial ? 16 : 11 }} />
              {markers && (
                <MapLibreGL.GeoJSONSource id="salonPin" data={markers}>
                  <MapLibreGL.Layer id="salonPinDot" type="circle"
                    paint={{ 'circle-radius': 11, 'circle-color': Colors.secondary,
                      'circle-stroke-width': 4, 'circle-stroke-color': Colors.primary }} />
                </MapLibreGL.GeoJSONSource>
              )}
            </MapLibreGL.Map>
          )}
          {!style && !failed && <ActivityIndicator style={styles.center} color={Colors.secondary} />}
          {failed && (
            <View style={styles.center}>
              <Text style={styles.body}>The map could not load. Your details are saved; check your connection.</Text>
              <Pressable accessibilityRole="button" style={styles.ghost} onPress={() => { setFailed(false); setStyle(null); }}>
                <Text style={styles.ghostText}>Retry map</Text>
              </Pressable>
            </View>
          )}
        </View>

        <View style={styles.footer}>
          <Text style={styles.body} accessibilityLiveRegion="polite">
            {notice || (draft ? `Pin at ${pinText(draft)}. Tap the map to move it.` : 'Tap the map where your salon is.')}
          </Text>
          <Pressable accessibilityRole="button" style={styles.ghost} onPress={useCurrent}>
            <Ionicons name="locate-outline" size={18} color={Colors.primary} />
            <Text style={styles.ghostText}>Use current location</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={!draft} onPress={() => onConfirm(draft)}
            style={[styles.primary, !draft && { opacity: 0.4 }]}>
            <Text style={styles.primaryText}>Confirm pin</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: Colors.background },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8, paddingVertical: 6 },
  icon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, fontWeight: '700', color: Colors.primary },
  mapBox: { flex: 1, backgroundColor: Colors.surfaceSecondary },
  center: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  footer: { padding: 16, gap: 10 },
  body: { color: Colors.textSecondary, lineHeight: 20, textAlign: 'center' },
  ghost: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface,
    flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  ghostText: { color: Colors.primary, fontWeight: '600' },
  primary: { minHeight: 52, borderRadius: 14, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: Colors.textLight, fontWeight: '700', fontSize: 16 },
});
