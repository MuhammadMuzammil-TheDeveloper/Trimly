import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, BackHandler, FlatList, Keyboard, Linking, Pressable, ScrollView, StyleSheet, Text,
  TextInput, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as MapLibreGL from '@maplibre/maplibre-react-native';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Colors from '../../../constants/Colors';
import useRecommendations from '../../../hooks/useRecommendations';
import useSalonDiscovery, { NEARBY_KM, readPosition } from '../../../hooks/useSalonDiscovery';
import useSalonPhotos from '../../../hooks/useSalonPhotos';
import useFavorites from '../../../hooks/useFavorites';
import MapSheet from '../../../components/Customer/MapSheet';
import RecommendationsPanel from '../../../components/Customer/RecommendationsPanel';
import SalonMarker from '../../../components/Customer/SalonMarker';
import SalonPreview from '../../../components/Customer/SalonPreview';
import SalonRow, { CLOSED } from '../../../components/Customer/SalonRow';
import { boundsOf, clampZoom, distanceLabel, groupSalons, isOnePlace, salonCoordinates } from '../../../utils/salonMap';

const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const MAP_WAIT = 15000;
const KARACHI = [67.0011, 24.8607];
const START_ZOOM = 12;
const MARKER_HEIGHT = 60;

const FILTERS = [
  { mode: 'nearby', label: 'Nearby', icon: 'navigate-outline' },
  { mode: 'all', label: 'All salons', icon: 'storefront-outline' },
  { mode: 'area', label: 'By area', icon: 'location-outline' },
];

const salonCount = count => `${count} ${count === 1 ? 'salon' : 'salons'}`;

// The map style without its text layers, whose fonts the style server does not provide.
async function fetchMapStyle(signal) {
  const response = await fetch(MAP_STYLE_URL, { signal });
  if (!response.ok) throw new Error('Map style unavailable');
  const style = await response.json();
  return { ...style, layers: style.layers.filter(layer => layer.type !== 'symbol') };
}

function RoundButton({ icon, label, onPress, color = Colors.primary, busy = false, style }) {
  return (
    <Pressable style={[styles.round, style]} onPress={onPress} disabled={busy} hitSlop={4}
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ busy }}>
      {busy ? <ActivityIndicator size="small" color={Colors.secondary} /> : <Ionicons name={icon} size={21} color={color} />}
    </Pressable>
  );
}

const ExploreScreen = ({ navigation }) => {
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();

  // P4-36: loads on focus, separately from salon discovery, so a failure never blocks the map.
  const recommendations = useRecommendations(focused);
  const [recommendationsOpen, setRecommendationsOpen] = useState(false);
  const openRecommended = (params) => {
    setRecommendationsOpen(false);
    if (params?.branchId) navigation.navigate('SalonDetails', params);
  };

  const discovery = useSalonDiscovery();
  const { salons, mode, query, loading, error, notice, results, userLocation, setUserLocation } = discovery;
  const favourites = useFavorites('salon', focused);

  const [text, setText] = useState('');
  const [selected, setSelected] = useState(null);
  // The salons of one shared marker, while the customer picks one of them.
  const [choices, setChoices] = useState(null);
  const [stop, setStop] = useState('collapsed');
  // A salon picked in the results returns to them when it is closed.
  const fromList = useRef(false);
  // What the keyboard's search button does: 'search', or 'area' after tapping By area.
  const [entering, setEntering] = useState('search');

  const cameraRef = useRef(null);
  const locationRequest = useRef(0);
  const cancelLocation = useCallback(() => {
    locationRequest.current++;
    setLocating(false);
  }, []);
  useEffect(() => {
    if (!focused) cancelLocation();
    return () => { locationRequest.current++; };
  }, [focused, cancelLocation]);
  const inputRef = useRef(null);
  const typing = useRef(false);
  const [mapStyle, setMapStyle] = useState(null);
  const [mapFailed, setMapFailed] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [mapTry, setMapTry] = useState(0);
  const [view, setView] = useState({ zoom: START_ZOOM, bounds: null });
  const zoomTarget = useRef(null);
  const [locating, setLocating] = useState(false);

  const [size, setSize] = useState({ screen: 0, top: 130, heading: 76, preview: 190 });
  const measure = (name, ignore) => event => {
    const height = Math.round(event.nativeEvent.layout.height);
    // The keyboard shrinks the screen for a moment; the sheet must not jump with it.
    if (!height || ignore?.()) return;
    setSize(previous => (Math.abs(previous[name] - height) < 2 ? previous : { ...previous, [name]: height }));
  };

  const screenHeight = size.screen || 600;
  const sheetMax = Math.max(200, screenHeight - size.top - 8);
  const stops = useMemo(() => {
    const fit = height => Math.min(sheetMax, height);
    if (selected) return { collapsed: fit(size.heading), half: fit(size.heading + size.preview) };
    return { collapsed: fit(size.heading), half: fit(Math.round(screenHeight * 0.5)), full: sheetMax };
  }, [selected, size.heading, size.preview, screenHeight, sheetMax]);
  const currentStop = stops[stop] ? stop : 'half';

  // Space the search bar and the sheet take from the map, so nothing is centred behind them.
  const padding = useCallback((sheet) => {
    const bottom = sheet + 16;
    const top = Math.max(0, Math.min(size.top + MARKER_HEIGHT, screenHeight - bottom - 40));
    return { top, bottom, left: 60, right: 60 };
  }, [size.top, screenHeight]);

  // ---------- map ----------
  useEffect(() => {
    let active = true;
    const request = new AbortController();
    const timer = setTimeout(() => request.abort(), MAP_WAIT);
    setMapFailed(false);
    fetchMapStyle(request.signal)
      .then(style => { if (active) setMapStyle(style); })
      .catch(() => { if (active) setMapFailed(true); })
      .finally(() => clearTimeout(timer));
    return () => { active = false; clearTimeout(timer); request.abort(); };
  }, [mapTry]);

  const reloadMap = () => {
    setMapStyle(null);
    setMapReady(false);
    setMapTry(value => value + 1);
  };

  // A map that failed leaves the list as the way to find a salon.
  useEffect(() => { if (mapFailed) setStop(now => (now === 'collapsed' ? 'half' : now)); }, [mapFailed]);

  const onRegion = ({ nativeEvent }) => {
    const { zoom, bounds } = nativeEvent || {};
    if (!Number.isFinite(zoom)) return;
    zoomTarget.current = null;
    setView({ zoom, bounds });
  };

  const zoomBy = (step) => {
    cancelLocation();
    zoomTarget.current = clampZoom((zoomTarget.current ?? view.zoom) + step);
    cameraRef.current?.zoomTo(zoomTarget.current, { duration: 250 });
  };

  const locate = async () => {
    if (locating) return;
    setLocating(true);
    const request = ++locationRequest.current;
    const { position, reason } = await readPosition().catch(() => ({}));
    if (request !== locationRequest.current || navigation.isFocused?.() === false) return;
    setLocating(false);
    if (position) {
      setUserLocation(position);
      cameraRef.current?.easeTo({ center: position, zoom: 14, padding: padding(stops[currentStop]), duration: 600 });
    } else if (reason === 'denied') {
      Alert.alert('Location is off', 'Allow location for Trimly in your phone settings to see where you are.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open settings', onPress: () => Linking.openSettings().catch(() => {}) },
      ]);
    } else {
      Alert.alert('Location not found', 'Check that location is switched on, then try again.');
    }
  };

  // ---------- choosing ----------
  const select = (salon) => {
    cancelLocation();
    setSelected(salon);
    setStop('half');
  };

  const dismiss = useCallback(() => {
    setSelected(null);
    setChoices(null);
    setStop('collapsed');
  }, []);

  // One step back: from a salon to the list it was picked from, then to the map.
  const stepBack = useCallback(() => {
    if (selected && (choices || fromList.current)) {
      setSelected(null);
      setStop('half');
    } else dismiss();
  }, [selected, choices, dismiss]);

  const onMarker = (event, group) => {
    cancelLocation();
    // The press would otherwise reach the map and close what it just opened.
    event?.stopPropagation?.();
    Keyboard.dismiss();
    fromList.current = false;
    if (group.salons.length === 1) {
      setChoices(null);
      select(group.salons[0]);
      return;
    }
    setSelected(null);
    setChoices(group.salons);
    setStop('half');
    const bounds = boundsOf(group.salons.map(salonCoordinates));
    if (!isOnePlace(bounds)) cameraRef.current?.fitBounds(bounds, { padding: padding(screenHeight * 0.5), duration: 500 });
  };

  const openDetails = salon => navigation.navigate('SalonDetails', { branchId: salon._id });

  const onRow = (salon) => {
    Keyboard.dismiss();
    if (mapFailed) openDetails(salon);
    else {
      fromList.current = true;
      select(salon);
    }
  };

  // Keeps the chosen salon visible above the sheet, also once the sheet's real height is known.
  const selectedId = selected ? String(selected._id) : '';
  const zoomNow = useRef(view.zoom);
  zoomNow.current = view.zoom;
  useEffect(() => {
    const center = salonCoordinates(selected);
    if (!mapReady || !center) return;
    cameraRef.current?.easeTo({ center, zoom: Math.max(zoomNow.current, 15), padding: padding(stops.half), duration: 500 });
  }, [selectedId, mapReady, stops.half]);

  // Shows new results: several are fitted, one is centred. A salon chosen meanwhile keeps the map.
  const shown = useRef(0);
  useEffect(() => {
    if (loading || !results || shown.current === results) return;
    if (selected || choices) { shown.current = results; return; }
    // A search, or anything the customer has to read, opens the list.
    const showList = mode === 'search' || mode === 'area' || !salons.length || !!notice;
    if (showList) setStop(now => (now === 'full' ? now : 'half'));
    if (!mapReady || !size.screen) return;
    shown.current = results;
    const space = padding(showList ? stops.half : stops[currentStop]);
    const places = salons.map(salonCoordinates).filter(Boolean);
    const bounds = boundsOf(mode === 'nearby' && userLocation && places.length ? [...places, userLocation] : places);
    if (!bounds) {
      if (userLocation && mode === 'nearby') {
        cameraRef.current?.easeTo({ center: userLocation, zoom: 13, padding: space, duration: 600 });
      }
    } else if (isOnePlace(bounds)) {
      cameraRef.current?.easeTo({ center: places[0], zoom: 15, padding: space, duration: 600 });
    } else {
      cameraRef.current?.fitBounds(bounds, { padding: space, duration: 600 });
    }
  }, [results, loading, mapReady, size.screen]);

  // Android's Back button closes what is open before it leaves Explore.
  const open = !!selected || !!choices || (stop !== 'collapsed' && !mapFailed);
  useEffect(() => {
    if (!focused || !open) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { stepBack(); return true; });
    return () => subscription.remove();
  }, [focused, open, stepBack]);

  // ---------- searching ----------
  const find = (nextMode, words = '') => {
    cancelLocation();
    Keyboard.dismiss();
    setSelected(null);
    setChoices(null);
    setEntering('search');
    discovery.load(nextMode, words);
  };

  const submit = (nextMode) => {
    const words = text.trim();
    if (words) find(nextMode, words);
    else {
      setEntering(nextMode);
      inputRef.current?.focus?.();
    }
  };

  const clearSearch = () => {
    cancelLocation();
    setText('');
    setEntering('search');
    if (mode !== 'search' && mode !== 'area') return;
    setSelected(null);
    setChoices(null);
    discovery.clear();
  };

  const onFilter = (nextMode) => {
    if (nextMode === 'area') { submit('area'); return; }
    setText('');
    find(nextMode);
  };

  // ---------- what is on the map ----------
  const { groups, named, selected: chosen } = useMemo(
    () => groupSalons(
      // A salon picked just before a new search finished stays on the map.
      selected && !salons.some(row => row._id === selected._id) ? [...salons, selected] : salons,
      { ...view, selectedId }
    ),
    [salons, view, selected, selectedId]
  );

  const rows = choices || (loading ? [] : salons);
  const [visiblePhotos, setVisiblePhotos] = useState([]);
  const onVisiblePhotos = useRef(({ viewableItems }) => {
    setVisiblePhotos(viewableItems.map(row => row.item?._id).filter(Boolean));
  }).current;
  const photosOf = useSalonPhotos([
    selectedId,
    ...visiblePhotos,
    ...(currentStop === 'collapsed' ? [] : rows.slice(0, 5).map(row => row._id)),
    ...groups.map(group => group.salons[0]._id),
  ]);

  const filterTitle = { nearby: 'Salons near you', all: 'All salons', area: `Salons in ${query}`, search: `Results for “${query}”` };
  let title = filterTitle[mode];
  let summary = mode === 'nearby' ? `${salonCount(salons.length)} within ${NEARBY_KM} km` : salonCount(salons.length);
  if (selected) {
    title = selected.name || 'Salon';
    summary = '';
  } else if (choices) {
    title = `${salonCount(choices.length)} here`;
    summary = 'Choose one to see it.';
  } else if (loading) summary = 'Finding salons…';
  else if (error) summary = 'Could not load salons';

  const saved = favourites.has(selectedId);
  const heading = (
    <View style={styles.heading}>
      <View style={styles.flex}>
        <Text style={styles.title} numberOfLines={2} accessibilityRole="header" maxFontSizeMultiplier={1.4}>{title}</Text>
        {!!summary && <Text style={styles.summary} accessibilityLiveRegion="polite">{summary}</Text>}
      </View>
      {!!selected && (
        <RoundButton busy={favourites.isBusy(selectedId)} onPress={() => favourites.toggle(selectedId)}
          icon={saved ? 'heart' : 'heart-outline'} color={saved ? CLOSED : Colors.primary}
          label={`${saved ? 'Remove from favourites' : 'Save to favourites'}: ${title}`} />
      )}
      {selected || choices ? (
        <RoundButton icon="close" label={selected && (choices || fromList.current) ? 'Back to the list' : 'Close'} onPress={stepBack} />
      ) : (
        <RoundButton icon={stop === 'collapsed' ? 'chevron-up' : 'chevron-down'}
          label={stop === 'collapsed' ? 'Show the list of salons' : 'Hide the list of salons'}
          onPress={() => setStop(stop === 'collapsed' ? 'half' : 'collapsed')} />
      )}
    </View>
  );

  const message = (words, action, onPress) => (
    <View style={styles.message}>
      <Text style={styles.messageText}>{words}</Text>
      <Pressable style={styles.messageButton} onPress={onPress} accessibilityRole="button">
        <Text style={styles.messageButtonText}>{action}</Text>
      </Pressable>
    </View>
  );

  let empty = message(`Nothing matches “${query}”. Try a shorter name or another area.`, 'Clear the search', clearSearch);
  if (loading) empty = <ActivityIndicator style={styles.message} color={Colors.secondary} />;
  else if (error) empty = message(error, 'Try again', discovery.retry);
  else if (mode === 'nearby') {
    empty = message(`No salon has joined Trimly within ${NEARBY_KM} km of you yet.`, 'Show all salons', () => find('all'));
  } else if (mode === 'all') empty = message('No salons have joined Trimly yet.', 'Check again', discovery.retry);

  const listTop = choices ? null : (
    <View>
      {!!notice && <Text style={styles.notice}>{notice}</Text>}
      {!!recommendations.view && (
        <Pressable style={styles.forYou} accessibilityRole="button" onPress={() => setRecommendationsOpen(true)}>
          <Ionicons name="star-outline" size={19} color={Colors.secondary} />
          <View style={styles.flex}>
            <Text style={styles.forYouTitle} numberOfLines={1}>{recommendations.view.title}</Text>
            <Text style={styles.forYouText} numberOfLines={2}>Barbers, services and salons picked from ratings and bookings</Text>
          </View>
          <Ionicons name="chevron-forward" size={17} color={Colors.textSecondary} />
        </Pressable>
      )}
    </View>
  );

  const marker = (group, isSelected) => {
    const id = (isSelected ? 'selected-' : 'salon-') + group.key;
    return (
      <MapLibreGL.Marker key={id} id={id} lngLat={group.at} anchor="bottom" style={{ zIndex: isSelected ? 2 : 1 }}
        onPress={event => onMarker(event, group)}>
        <SalonMarker group={group} named={named} selected={isSelected} photos={photosOf(group.salons[0]._id)} />
      </MapLibreGL.Marker>
    );
  };

  return (
    <View style={styles.screen} testID="explore" onLayout={measure('screen', () => typing.current)}>
      {!!mapStyle && !mapFailed && (
        <MapLibreGL.Map key={mapTry} style={styles.map} mapStyle={mapStyle} logo={false} attribution
          attributionPosition={{ top: size.top + 8, left: 8 }} compass={false} touchRotate={false} touchPitch={false}
          onPress={() => { Keyboard.dismiss(); dismiss(); }} onRegionDidChange={onRegion}
          onDidFinishLoadingStyle={() => setMapReady(true)} onDidFinishLoadingMap={() => setMapReady(true)}
          onDidFailLoadingMap={() => { if (!mapReady) setMapFailed(true); }}>
          <MapLibreGL.Camera ref={cameraRef} initialViewState={{ center: KARACHI, zoom: START_ZOOM }} />
          {!!userLocation && (
            <MapLibreGL.GeoJSONSource id="userLocation" data={{ type: 'Feature', properties: {},
              geometry: { type: 'Point', coordinates: userLocation } }}>
              <MapLibreGL.Layer id="userLocationCircle" type="circle" paint={{ 'circle-radius': 8, 'circle-color': '#2583E9',
                'circle-stroke-width': 3, 'circle-stroke-color': '#FFFFFF' }} />
            </MapLibreGL.GeoJSONSource>
          )}
          {groups.map(group => marker(group, false))}
          {!!chosen && marker(chosen, true)}
        </MapLibreGL.Map>
      )}

      {!mapFailed && !mapReady && (
        <View style={[styles.mapState, { top: size.top }]} pointerEvents="none">
          <ActivityIndicator color={Colors.secondary} />
        </View>
      )}
      {mapFailed && (
        <View style={[styles.mapState, { top: size.top }]}>
          <Text style={styles.messageText}>The map could not be loaded. You can still use the list below.</Text>
          <Pressable style={styles.messageButton} onPress={reloadMap} accessibilityRole="button" accessibilityLabel="Reload the map">
            <Text style={styles.messageButtonText}>Reload the map</Text>
          </Pressable>
        </View>
      )}

      {/* The controls sit above the closed sheet and go under it when it opens. */}
      {!mapFailed && (
        <View style={[styles.controls, { bottom: stops.collapsed + 16 }]}>
          <RoundButton icon="add" label="Zoom in" onPress={() => zoomBy(1)} />
          <RoundButton icon="remove" label="Zoom out" onPress={() => zoomBy(-1)} />
          <RoundButton icon="locate-outline" label="Show my location" onPress={locate} busy={locating} />
        </View>
      )}

      <MapSheet max={sheetMax} stops={stops} stop={currentStop} heading={heading} onHeading={measure('heading')}
        onStop={next => { if (next === 'collapsed' && (selected || choices)) dismiss(); else setStop(next); }}>
        {selected ? (
          <ScrollView showsVerticalScrollIndicator={false}>
            <View onLayout={measure('preview')}>
              <SalonPreview salon={selected} photos={photosOf(selectedId)} distance={distanceLabel(userLocation, selected)}
                onOpen={() => openDetails(selected)} />
            </View>
          </ScrollView>
        ) : (
          <FlatList data={rows} onViewableItemsChanged={onVisiblePhotos} keyExtractor={row => String(row._id)} keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <SalonRow salon={item} photos={photosOf(item._id)} distance={distanceLabel(userLocation, item)} onPress={() => onRow(item)} />
            )}
            ListHeaderComponent={listTop} ListEmptyComponent={empty}
            // The part of the sheet below the screen must not hide the last salon.
            contentContainerStyle={{ paddingBottom: sheetMax - stops[currentStop] + 20 }} />
        )}
      </MapSheet>

      <View style={[styles.top, { paddingTop: insets.top + 10 }]} pointerEvents="box-none" onLayout={measure('top')}>
        <View style={styles.searchLine}>
          <View style={styles.search}>
            <Pressable style={styles.searchIcon} onPress={() => submit(entering)} accessibilityRole="button" accessibilityLabel="Search">
              <Ionicons name="search" size={20} color={Colors.primary} />
            </Pressable>
            <TextInput ref={inputRef} style={styles.input} value={text} onChangeText={value => { cancelLocation(); setText(value); }} maxLength={80}
              placeholder={entering === 'area' ? 'Type an area, like Gulshan' : 'Salon, area or street'} placeholderTextColor={Colors.textSecondary} returnKeyType="search"
              accessibilityLabel="Search salons by name, area or street" autoCorrect={false} maxFontSizeMultiplier={1.3}
              onFocus={() => { typing.current = true; }} onBlur={() => { typing.current = false; }}
              onSubmitEditing={() => submit(entering)} />
            {(text.length > 0 || mode === 'search' || mode === 'area') && (
              <Pressable style={styles.searchIcon} onPress={clearSearch} accessibilityRole="button" accessibilityLabel="Clear search">
                <Ionicons name="close" size={20} color={Colors.textSecondary} />
              </Pressable>
            )}
          </View>
          <RoundButton icon="heart-outline" label="Your favourites" style={styles.favourites}
            onPress={() => navigation.navigate('Favorites')} />
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.filters}>
          {FILTERS.map(filter => {
            const on = filter.mode === mode;
            return (
              <Pressable key={filter.mode} style={[styles.filter, on && styles.filterOn]} onPress={() => onFilter(filter.mode)}
                accessibilityRole="button" accessibilityState={{ selected: on }} hitSlop={{ top: 3, bottom: 3 }}>
                <Ionicons name={filter.icon} size={15} color={on ? Colors.accent : Colors.textSecondary} />
                <Text style={[styles.filterText, on && styles.filterTextOn]} maxFontSizeMultiplier={1.3}>{filter.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      <RecommendationsPanel visible={recommendationsOpen} result={recommendations}
        onClose={() => setRecommendationsOpen(false)} onOpenSalon={openRecommended} />
    </View>
  );
};

const floating = {
  elevation: 4, shadowColor: Colors.black, shadowOpacity: 0.12, shadowRadius: 6, shadowOffset: { width: 0, height: 2 },
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#EAE6DF', overflow: 'hidden' },
  flex: { flex: 1 },
  map: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },

  // Above the sheet, whose shadow would otherwise lift it over the search bar on Android.
  top: { position: 'absolute', top: 0, left: 0, right: 0, paddingBottom: 6, zIndex: 20, elevation: 20 },
  searchLine: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 },
  search: { flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 50, borderRadius: 16, backgroundColor: Colors.surface, ...floating },
  searchIcon: { width: 46, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, minHeight: 48, paddingVertical: 8, fontSize: 15, color: Colors.text },
  filters: { gap: 8, paddingHorizontal: 16, paddingVertical: 9 },
  filter: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 14, borderRadius: 20,
    backgroundColor: Colors.surface, ...floating },
  filterOn: { backgroundColor: Colors.primary },
  filterText: { fontSize: 14, fontWeight: '600', color: Colors.text },
  filterTextOn: { color: Colors.textLight },

  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.background },
  favourites: { width: 50, height: 50, borderRadius: 16, backgroundColor: Colors.surface, ...floating },
  controls: { position: 'absolute', right: 16, gap: 8, padding: 4, borderRadius: 28, backgroundColor: Colors.surface, ...floating },
  mapState: { position: 'absolute', left: 32, right: 32, paddingTop: 40, alignItems: 'center', gap: 12 },

  heading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 20, paddingRight: 14, paddingBottom: 10 },
  title: { fontSize: 20, lineHeight: 26, fontWeight: '700', color: Colors.text },
  summary: { marginTop: 1, fontSize: 13, color: Colors.textSecondary },

  forYou: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 20, marginTop: 2, marginBottom: 6, padding: 14,
    borderRadius: 16, backgroundColor: Colors.background },
  forYouTitle: { fontSize: 15, fontWeight: '700', color: Colors.text },
  forYouText: { marginTop: 1, fontSize: 13, lineHeight: 18, color: Colors.textSecondary },
  notice: { marginHorizontal: 20, marginBottom: 8, fontSize: 13, lineHeight: 19, color: Colors.textSecondary },

  message: { paddingHorizontal: 28, paddingVertical: 22, alignItems: 'center', gap: 12 },
  messageText: { fontSize: 14, lineHeight: 21, textAlign: 'center', color: Colors.text },
  messageButton: { minHeight: 46, paddingHorizontal: 20, justifyContent: 'center', borderRadius: 14, backgroundColor: Colors.primary },
  messageButtonText: { fontSize: 14, fontWeight: '700', color: Colors.accent },
});

export default ExploreScreen;
