import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, BackHandler, FlatList, Keyboard, Linking, Pressable, ScrollView, StatusBar, Text, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as MapLibreGL from '@maplibre/maplibre-react-native';
import { useIsFocused } from '@react-navigation/native';
import { ScreenHeader } from '../../../components/ui/Surfaces';
import SalonCard from '../../../components/Customer/SalonCard';
import { bk } from '../../../constants/bookingTheme';
import { SearchField } from '../../../components/ui/Controls';
import useMapStyle from '../../../hooks/useMapStyle';
import useExploreLayout from '../../../hooks/useExploreLayout';

import { useTheme, useThemedStyles } from '../../../theme/useTheme';
import useRecommendations from '../../../hooks/useRecommendations';
import useSalonDiscovery, { NEARBY_KM, readPosition } from '../../../hooks/useSalonDiscovery';
import useSalonPhotos from '../../../hooks/useSalonPhotos';
import useFavorites from '../../../hooks/useFavorites';
import useMotionEnabled from '../../../hooks/useMotionEnabled';
import MapSheet from '../../../components/Customer/MapSheet';
import RecommendationsPanel from '../../../components/Customer/RecommendationsPanel';
import SalonMarker from '../../../components/Customer/SalonMarker';
import SalonPreview, { PreviewPhotos } from '../../../components/Customer/SalonPreview';
import SalonRow from '../../../components/Customer/SalonRow';
import { boundsOf, clampZoom, distanceLabel, groupSalons, isOnePlace, salonCoordinates } from '../../../utils/salonMap';
import { toast } from '../../../utils/toast';

const KARACHI = [67.0011, 24.8607];
const START_ZOOM = 12;

const FILTERS = [
  { mode: 'nearby', label: 'Nearby', icon: 'navigate-outline' },
  { mode: 'all', label: 'All salons', icon: 'storefront-outline' },
  { mode: 'area', label: 'By area', icon: 'location-outline' },
];

const salonCount = count => `${count} ${count === 1 ? 'salon' : 'salons'}`;

function RoundButton({ icon, label, onPress, color, busy = false, style }) {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  return (
    <Pressable style={({ pressed }) => [styles.round, style, pressed && styles.pressed]} onPress={onPress} disabled={busy} hitSlop={4}
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ busy }}>
      {busy ? <ActivityIndicator size="small" color={color || colors.onCard} /> : <Ionicons name={icon} size={21} color={color || colors.onCard} />}
    </Pressable>
  );
}

const ExploreScreen = ({ navigation }) => {
  const focused = useIsFocused();
  // The list comes first. The map is opened by its button and then stays ready underneath.
  const [showMap, setShowMap] = useState(false);
  const [mapOpened, setMapOpened] = useState(false);
  const { colors, map, motion, minTouchSize } = useTheme();
  const animate = useMotionEnabled();
  // A location request may finish after the user changes their motion preference.
  const allowMotion = useRef(animate);
  allowMotion.current = animate;
  const duration = ms => allowMotion.current ? ms : 0;
  const styles = useThemedStyles(makeStyles);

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
  const { tiles, failed: mapFailed, ready: mapReady, retry: reloadMap,
    attempt: mapTry, onReady, onFailure } = useMapStyle(true, map);
  const [view, setView] = useState({ zoom: START_ZOOM, bounds: null });
  const zoomTarget = useRef(null);
  const [locating, setLocating] = useState(false);

  const { measure, size, screenHeight, sheetMax, photoHeight, stops, currentStop, padding } =
    useExploreLayout(selected, stop);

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
    cameraRef.current?.zoomTo(zoomTarget.current, { duration: duration(motion.zoom) });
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
      cameraRef.current?.easeTo({ center: position, zoom: 14, padding: padding(stops[currentStop]), duration: duration(motion.locate) });
    } else if (reason === 'denied') {
      Alert.alert('Location is off', 'Allow location for Trimly in your phone settings to see where you are.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open settings', onPress: () => Linking.openSettings().catch(() => {}) },
      ]);
    } else {
      toast.warning('Please switch on location and try again.');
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
    if (!isOnePlace(bounds)) cameraRef.current?.fitBounds(bounds, { padding: padding(screenHeight * 0.5), duration: duration(motion.focus) });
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
    cameraRef.current?.easeTo({ center, zoom: Math.max(zoomNow.current, 15), padding: padding(stops.half), duration: duration(motion.focus) });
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
        cameraRef.current?.easeTo({ center: userLocation, zoom: 13, padding: space, duration: duration(motion.locate) });
      }
    } else if (isOnePlace(bounds)) {
      cameraRef.current?.easeTo({ center: places[0], zoom: 15, padding: space, duration: duration(motion.locate) });
    } else {
      cameraRef.current?.fitBounds(bounds, { padding: space, duration: duration(motion.locate) });
    }
  }, [results, loading, mapReady, size.screen]);

  // Android's Back button closes what is open on the map, then returns to the list.
  const open = !!selected || !!choices || (stop !== 'collapsed' && !mapFailed);
  useEffect(() => {
    if (!focused || !showMap) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (open) stepBack();
      else setShowMap(false);
      return true;
    });
    return () => subscription.remove();
  }, [focused, showMap, open, stepBack]);

  const openMap = () => {
    Keyboard.dismiss();
    setMapOpened(true);
    setShowMap(true);
  };
  const openList = () => {
    cancelLocation();
    dismiss();
    setShowMap(false);
  };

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
    // Pictures for the recommended salons and services, while that screen is open.
    ...(recommendationsOpen ? [...(recommendations.view?.salons || []), ...(recommendations.view?.services || [])]
      .map(item => item.salonId) : []),
    selectedId,
    ...visiblePhotos,
    ...(showMap && currentStop === 'collapsed' ? [] : rows.slice(0, 5).map(row => row._id)),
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
  const controlBottom = stops[currentStop] + 12;
  const mapSpace = screenHeight - size.top - controlBottom;
  const selectedPhotos = selected ? photosOf(selectedId) : [];
  const gallery = selectedPhotos.length > 0 && photoHeight > 0;
  const saveButton = selected && (
    <RoundButton busy={favourites.isBusy(selectedId)} onPress={() => favourites.toggle(selectedId)}
      icon={saved ? 'heart' : 'heart-outline'} style={gallery && styles.photoControl}
      color={saved ? (gallery ? colors.favouriteOnPhoto : colors.favourite) : (gallery ? colors.onPhoto : colors.onCard)}
      label={`${saved ? 'Remove from favourites' : 'Save to favourites'}: ${title}`} />
  );
  const closeButton = (
    <RoundButton icon="close" label={selected && (choices || fromList.current) ? 'Back to the list' : 'Close'}
      style={gallery && styles.photoControl} color={gallery ? colors.onPhoto : colors.onCard} onPress={stepBack} />
  );
  const heading = gallery ? (
    <View style={styles.gallery}>
      <PreviewPhotos key={selectedId} name={title} photos={selectedPhotos} height={photoHeight}
        onOpen={() => openDetails(selected)} />
      <View pointerEvents="box-none" style={styles.photoActions}>
        {saveButton}
        {closeButton}
      </View>
    </View>
  ) : (
    <View style={styles.heading}>
      <View style={styles.flex}>
        <Text style={styles.title} numberOfLines={2} accessibilityRole="header" maxFontSizeMultiplier={1.4}>{title}</Text>
        {!!summary && <Text style={styles.summary} accessibilityLiveRegion="polite">{summary}</Text>}
      </View>
      {saveButton}
      {selected || choices ? closeButton : (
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
  if (loading) empty = <ActivityIndicator style={styles.message} color={colors.goldOnCard} />;
  else if (error) empty = message(error, 'Try again', discovery.retry);
  else if (mode === 'nearby') {
    empty = message(`No salon has joined Trimly within ${NEARBY_KM} km of you yet.`, 'Show all salons', () => find('all'));
  } else if (mode === 'all') empty = message('No salons have joined Trimly yet.', 'Check again', discovery.retry);

  const listTop = choices ? null : (
    <View>
      {!!notice && <Text style={styles.notice}>{notice}</Text>}
      {/* Always offered, so a slow or failed load never makes it vanish. The panel can retry. */}
      <Pressable style={({ pressed }) => [styles.forYou, pressed && styles.pressed]} accessibilityRole="button"
          onPress={() => setRecommendationsOpen(true)}>
          <View style={styles.forYouIcon}>
            <Ionicons name="sparkles" size={16} color={bk.c.onGold} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.forYouTitle} numberOfLines={1}>{recommendations.view?.title || 'Recommended for you'}</Text>
            <Text style={styles.forYouText} numberOfLines={1}>
              {recommendations.view ? 'Based on ratings and bookings'
                : recommendations.loading ? 'Finding your matches…'
                  : recommendations.error ? 'Could not load. Tap to retry' : 'Based on ratings and bookings'}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={bk.c.goldSoft} />
      </Pressable>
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
      {focused && <StatusBar barStyle="light-content" backgroundColor={colors.chrome} />}
      {mapOpened && (
      <View style={styles.map} accessibilityElementsHidden={!showMap}
        importantForAccessibility={showMap ? 'auto' : 'no-hide-descendants'}>
      {!!tiles && !mapFailed && (
        <MapLibreGL.Map key={mapTry} style={styles.map} mapStyle={tiles} logo={false} attribution
          attributionPosition={{ top: size.top + 8, left: 8 }} compass={false} touchRotate={false} touchPitch={false}
          onPress={() => { Keyboard.dismiss(); dismiss(); }} onRegionDidChange={onRegion}
          onDidFinishLoadingStyle={onReady} onDidFinishLoadingMap={onReady}
          onDidFailLoadingMap={onFailure}>
          <MapLibreGL.Camera ref={cameraRef} initialViewState={{ center: KARACHI, zoom: START_ZOOM }} />
          {!!userLocation && (
            <MapLibreGL.GeoJSONSource id="userLocation" data={{ type: 'Feature', properties: {},
              geometry: { type: 'Point', coordinates: userLocation } }}>
              <MapLibreGL.Layer id="userLocationCircle" type="circle" paint={{ 'circle-radius': 8, 'circle-color': colors.location,
                'circle-stroke-width': 3, 'circle-stroke-color': colors.onPhoto }} />
            </MapLibreGL.GeoJSONSource>
          )}
          {groups.map(group => marker(group, false))}
          {!!chosen && marker(chosen, true)}
        </MapLibreGL.Map>
      )}

      {!mapFailed && !mapReady && (
        <View style={[styles.mapState, { top: size.top }]} pointerEvents="none">
          <ActivityIndicator color={colors.text} />
        </View>
      )}
      {mapFailed && (
        <View style={[styles.mapState, styles.mapError, { top: size.top }]}>
          <Text style={styles.messageText}>The map could not be loaded. You can still use the list below.</Text>
          <Pressable style={styles.messageButton} onPress={reloadMap} accessibilityRole="button" accessibilityLabel="Reload the map">
            <Text style={styles.messageButtonText}>Reload the map</Text>
          </Pressable>
        </View>
      )}

      {/* Keep the controls together above the sheet, including on short screens. */}
      {!mapFailed && mapSpace >= minTouchSize + 8 && (
        <View style={[styles.controls, mapSpace < minTouchSize * 3 + 8 && styles.compactControls,
          { bottom: controlBottom }]}>
          <RoundButton style={styles.mapControl} color={colors.onChrome} icon="add" label="Zoom in" onPress={() => zoomBy(1)} />
          <RoundButton style={styles.mapControl} color={colors.onChrome} icon="remove" label="Zoom out" onPress={() => zoomBy(-1)} />
          <RoundButton style={styles.mapControl} color={colors.onChrome} icon="locate-outline" label="Show my location" onPress={locate} busy={locating} />
        </View>
      )}

      <MapSheet animate={animate} max={sheetMax} stops={stops} stop={currentStop} heading={heading} onHeading={measure('heading')}
        onStop={next => { if (next === 'collapsed' && (selected || choices)) dismiss(); else setStop(next); }}>
        {selected ? (
          <ScrollView showsVerticalScrollIndicator={false}>
            <View onLayout={measure('preview')}>
              <SalonPreview gallery={gallery} salon={selected} photos={selectedPhotos} distance={distanceLabel(userLocation, selected)}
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

      {/* Back to the list, where the Map button sits on the list. It stays just above the sheet. */}
      {showMap && (
        <Pressable style={({ pressed }) => [styles.mapButton, styles.listButton, pressed && styles.pressed,
          { bottom: Math.max(bk.spacing.lg, Math.min(controlBottom, screenHeight - size.top - 52)) },
          mapSpace < minTouchSize * 3 + 8 && styles.listButtonAside]}
          onPress={openList} accessibilityRole="button" accessibilityLabel="Back to the list">
          <Ionicons name="list-outline" size={17} color={bk.c.onGold} />
          <Text style={styles.mapButtonText}>List</Text>
        </Pressable>
      )}

      </View>
      )}

      {!showMap && (
        <View style={[styles.listView, { paddingTop: size.top }]}>
          <FlatList data={loading ? [] : salons} keyExtractor={row => String(row._id)} keyboardShouldPersistTaps="handled"
            onViewableItemsChanged={onVisiblePhotos} showsVerticalScrollIndicator={false}
            renderItem={({ item }) => (
              <SalonCard salon={item} photos={photosOf(item._id)} distance={distanceLabel(userLocation, item)}
                onPress={() => openDetails(item)} saved={favourites.has(String(item._id))}
                saving={favourites.isBusy(String(item._id))} onSave={() => favourites.toggle(String(item._id))} />
            )}
            ListHeaderComponent={(
              <View>
                <View style={styles.listHeading}>
                  <Text style={styles.listTitle} accessibilityRole="header">{filterTitle[mode]}</Text>
                  <Text style={styles.listSummary} accessibilityLiveRegion="polite">
                    {loading ? 'Finding salons…' : error ? 'Could not load salons' : summary}
                  </Text>
                </View>
                {listTop}
              </View>
            )}
            ListEmptyComponent={empty} contentContainerStyle={styles.listContent} />
          <Pressable style={({ pressed }) => [styles.mapButton, pressed && styles.pressed]} onPress={openMap}
            accessibilityRole="button">
            <Ionicons name="map-outline" size={17} color={bk.c.onGold} />
            <Text style={styles.mapButtonText}>Map</Text>
          </Pressable>
        </View>
      )}

      <View style={styles.top} pointerEvents="box-none" onLayout={measure('top')}>
        <ScreenHeader title="Explore" actions={
          <View style={styles.actions}>
            <RoundButton icon="heart-outline" label="Your favourites" style={styles.headerAction}
              color={colors.onChrome} onPress={() => navigation.navigate('Favorites')} />
            <RoundButton icon="notifications-outline" label="Notifications" style={styles.headerAction}
              color={colors.onChrome} onPress={() => navigation.navigate('Notifications')} />
          </View>
        }>
          <SearchField inputRef={inputRef} value={text} onChangeText={value => { cancelLocation(); setText(value); }}
            placeholder={entering === 'area' ? 'Type an area, like Gulshan' : 'Search salons or areas'}
            accessibilityLabel="Search salons by name, area or street" maxLength={80} maxFontSizeMultiplier={1.3}
            onFocus={() => { typing.current = true; }} onBlur={() => { typing.current = false; }}
            onSubmitEditing={() => submit(entering)} onSearch={() => submit(entering)}
            showClear={!!text || mode === 'search' || mode === 'area'} onClear={clearSearch} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.filters}>
            {FILTERS.map(filter => {
              const on = filter.mode === (entering === 'area' ? 'area' : mode);
              return (
                <Pressable key={filter.mode} style={({ pressed }) => [styles.filter, on && styles.filterOn, pressed && styles.pressed]} onPress={() => onFilter(filter.mode)}
                  accessibilityRole="button" accessibilityState={{ selected: on }} hitSlop={{ top: 6, bottom: 6 }}>
                  <Ionicons name={filter.icon} size={14} color={on ? colors.onSelected : colors.onChrome} />
                  <Text style={[styles.filterText, on && styles.filterTextOn]} maxFontSizeMultiplier={1.3}>{filter.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </ScreenHeader>
      </View>

      <RecommendationsPanel visible={recommendationsOpen} result={recommendations}
        onClose={() => setRecommendationsOpen(false)} onOpenSalon={openRecommended} photosOf={photosOf} />
    </View>
  );
};

function makeStyles({ colors, typography, shadows, radius, minTouchSize }) {
  return {
    screen: { flex: 1, backgroundColor: colors.background, overflow: 'hidden' },
    flex: { flex: 1 },
    map: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
    top: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 20, elevation: 20 },
    listView: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: bk.c.background },
    listContent: { paddingBottom: 96 },
    listHeading: { paddingHorizontal: bk.spacing.lg, paddingTop: bk.spacing.md, paddingBottom: bk.spacing.sm, gap: 2 },
    listTitle: { ...bk.label, fontSize: 16 },
    listSummary: { ...bk.muted, fontSize: 12 },
    mapButton: { position: 'absolute', bottom: bk.spacing.lg, alignSelf: 'center', flexDirection: 'row', alignItems: 'center',
      gap: bk.spacing.sm, minHeight: 44, paddingHorizontal: bk.spacing.xl, borderRadius: bk.radius.pill,
      backgroundColor: bk.c.fill, ...shadows.card },
    mapButtonText: { ...bk.label, fontSize: 13, color: bk.c.onGold },
    listButton: { zIndex: 15, elevation: 15 },
    // With little map left the zoom buttons lie in a row on the right, so this moves left.
    listButtonAside: { alignSelf: 'flex-start', left: 12 },
    actions: { flexDirection: 'row', alignItems: 'center' },
    headerAction: { backgroundColor: 'transparent' },
    mapControl: { backgroundColor: 'transparent' },
    filters: { gap: 8 },
    filter: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 34, paddingHorizontal: 12,
      borderRadius: radius.pill, backgroundColor: colors.chrome, borderWidth: 1, borderColor: colors.outline },
    filterOn: { backgroundColor: colors.selected, borderColor: colors.selected },
    filterText: { ...typography.caption, fontSize: 12, fontWeight: '600', color: colors.onChrome },
    filterTextOn: { color: colors.onSelected },
    gallery: { marginHorizontal: 12, marginBottom: 8 },
    photoActions: { position: 'absolute', top: 6, left: 6, right: 6, flexDirection: 'row', justifyContent: 'space-between' },
    photoControl: { backgroundColor: colors.photoShade },
    pressed: { opacity: 0.75 },
    round: { width: minTouchSize, height: minTouchSize, borderRadius: radius.pill,
      alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card },
    compactControls: { flexDirection: 'row' },
    controls: { position: 'absolute', right: 12, borderRadius: radius.pill,
      backgroundColor: colors.chrome, borderWidth: 1, borderColor: colors.outline, ...shadows.card },
    mapState: { position: 'absolute', left: 16, right: 16, padding: 12, alignItems: 'center', gap: 8 },
    mapError: { marginTop: 8, backgroundColor: colors.card, borderRadius: radius.md },
    heading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 20, paddingRight: 14, paddingBottom: 10 },
    title: { ...typography.subheading, fontSize: 17, color: colors.onCard },
    summary: { marginTop: 1, ...typography.caption, color: colors.onCardMuted },

    forYou: { flexDirection: 'row', alignItems: 'center', gap: bk.spacing.md, marginHorizontal: bk.spacing.lg,
      marginBottom: bk.spacing.md, minHeight: 52, paddingVertical: bk.spacing.sm, paddingLeft: bk.spacing.sm,
      paddingRight: bk.spacing.md, borderRadius: radius.pill, backgroundColor: bk.c.raised, borderWidth: 1,
      borderColor: bk.c.gold },
    forYouIcon: { width: 36, height: 36, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center',
      backgroundColor: bk.c.fill },
    forYouTitle: { fontSize: 13, fontWeight: '700', color: bk.c.text },
    forYouText: { fontSize: 11, lineHeight: 16, color: bk.c.muted },
    notice: { marginHorizontal: 20, marginBottom: 8, fontSize: 13, lineHeight: 19, color: colors.onCardMuted },

    message: { paddingHorizontal: 28, paddingVertical: 22, alignItems: 'center', gap: 12 },
    messageText: { fontSize: 14, lineHeight: 21, textAlign: 'center', color: colors.onCard },
    messageButton: { minHeight: 46, paddingHorizontal: 20, justifyContent: 'center', borderRadius: 14, backgroundColor: bk.c.fill },
    messageButtonText: { fontSize: 14, fontWeight: '700', color: bk.c.onGold },
  };
}

export default ExploreScreen;
