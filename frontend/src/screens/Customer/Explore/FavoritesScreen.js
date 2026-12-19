import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, FlatList, Pressable, RefreshControl, StyleSheet, Text, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Colors from '../../../constants/Colors';
import { BarberAvatar, barberName, barberPhoto, barberSkills } from '../../../components/Customer/BarberCard';
import SalonThumb from '../../../components/Customer/SalonThumb';
import useSalonPhotos from '../../../hooks/useSalonPhotos';
import favoriteService from '../../../services/favoriteService';
import useAuthStore from '../../../store/useAuthStore';
import { accountOf, idOf } from '../../../utils/bookingUtils';
import { ratingLabel } from '../../../utils/recommendations';
import { messageOf } from '../../../utils/responseUtils';
import { salonPlace } from '../../../utils/salonMap';

const TABS = {
  salon: { title: 'Salons', read: 'getFavoriteSalons', remove: 'removeFavoriteSalon',
    empty: 'Tap the heart on a salon and it will be kept here.' },
  barber: { title: 'Barbers', read: 'getFavoriteBarbers', remove: 'removeFavoriteBarber',
    empty: 'Tap the heart beside a barber on a salon’s page and they will be kept here.' },
};
const START = { account: '', rows: [], loading: true, error: '' };

// One saved salon or barber. The heart is a separate control beside the card's main press.
function FavoriteCard({ name, detail, rating, picture, hint, onOpen, removing, onRemove }) {
  return (
    <View style={styles.card}>
      <Pressable style={({ pressed }) => [styles.main, pressed && styles.pressed]} onPress={onOpen} accessibilityRole="button"
        accessibilityLabel={[name, detail, rating].filter(Boolean).join(', ')} accessibilityHint={hint}>
        {picture}
        <View style={styles.text}>
          <Text style={styles.name} numberOfLines={2}>{name}</Text>
          {!!detail && <Text style={styles.detail} numberOfLines={2}>{detail}</Text>}
          <View style={styles.rating}>
            <Ionicons name="star" size={13} color={Colors.secondary} />
            <Text style={styles.detail}>{rating}</Text>
          </View>
        </View>
      </Pressable>
      <Pressable style={styles.heart} onPress={onRemove} disabled={removing} accessibilityRole="button"
        accessibilityState={{ busy: removing }} accessibilityLabel={`Remove from favourites: ${name}`}>
        {removing ? <ActivityIndicator size="small" color={Colors.secondary} /> : <Ionicons name="heart" size={22} color="#A23B33" />}
      </Pressable>
    </View>
  );
}

const FavoritesScreen = ({ navigation }) => {
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const account = useAuthStore(accountOf);
  const [tab, setTab] = useState('salon');
  const [lists, setLists] = useState({ salon: START, barber: START });
  const [refreshing, setRefreshing] = useState(false);
  const [removing, setRemoving] = useState([]);
  const reading = useRef({ salon: 0, barber: 0 });
  const sending = useRef(new Set());

  // Salons and barbers load separately, so one failing never hides the other.
  const load = useCallback(async (kind) => {
    const number = ++reading.current[kind];
    const current = () => number === reading.current[kind] && accountOf(useAuthStore.getState()) === account;
    const { token } = useAuthStore.getState();
    const put = change => setLists(previous => ({
      ...previous, [kind]: { ...(previous[kind].account === account ? previous[kind] : START), account, ...change },
    }));
    if (!account || !token) {
      put({ rows: [], loading: false, error: 'Please sign in to see your favourites.' });
      return;
    }
    put({ loading: true, error: '' });
    try {
      const reply = await favoriteService[TABS[kind].read](token);
      const rows = (Array.isArray(reply?.favorites) ? reply.favorites : []).filter(row => row?.[kind]?._id);
      if (current()) put({ rows, loading: false });
    } catch (error) {
      if (current()) put({ loading: false, error: messageOf(error, 'Your favourites could not be loaded.') });
    }
  }, [account]);

  useEffect(() => {
    if (!focused) return undefined;
    load('salon');
    load('barber');
    return () => { reading.current.salon++; reading.current.barber++; };
  }, [focused, load]);

  const refresh = async () => {
    setRefreshing(true);
    await load(tab);
    setRefreshing(false);
  };

  const remove = async (kind, id) => {
    if (!account || !useAuthStore.getState().token ||
        accountOf(useAuthStore.getState()) !== account ||
        sending.current.has(id)) return;
    sending.current.add(id);
    setRemoving([...sending.current]);
    try {
      await favoriteService[TABS[kind].remove](id, useAuthStore.getState().token);
      if (accountOf(useAuthStore.getState()) !== account) return;
      // A list still on its way was read before this change.
      reading.current[kind]++;
      setLists(previous => (previous[kind].account !== account ? previous : { ...previous, [kind]: {
        ...previous[kind], loading: false, rows: previous[kind].rows.filter(row => row[kind]._id !== id) } }));
    } catch (error) {
      if (accountOf(useAuthStore.getState()) === account) {
        Alert.alert('Not removed', messageOf(error, 'Check your connection and try again.'));
      }
    } finally {
      sending.current.delete(id);
      setRemoving([...sending.current]);
    }
  };

  const openBarber = (barber) => {
    const branchId = idOf(barber.currentBranchId);
    if (branchId) navigation.navigate('SalonDetails', { branchId, preselectBarberId: barber._id });
    else Alert.alert(barberName(barber), 'This barber is not working at a salon on Trimly right now.');
  };

  const shown = kind => (lists[kind].account === account ? lists[kind] : START);
  const { rows, loading, error } = shown(tab);
  const [visiblePhotos, setVisiblePhotos] = useState([]);
  const onVisiblePhotos = useRef(({ viewableItems }) => {
    setVisiblePhotos(viewableItems.map(row => row.item?.salon?._id).filter(Boolean));
  }).current;
  const photosOf = useSalonPhotos(tab === 'salon'
    ? [...visiblePhotos.filter(id => rows.some(row => row.salon._id === id)),
       ...rows.map(row => row.salon._id)]
    : []);

  const renderItem = ({ item }) => {
    const row = item[tab];
    const common = { rating: ratingLabel(row.avgRating, row.ratingCount), removing: removing.includes(row._id), onRemove: () => remove(tab, row._id) };
    return tab === 'salon' ? (
      <FavoriteCard {...common} name={row.name || 'Salon'} detail={salonPlace(row)} hint="Opens the salon"
        picture={<SalonThumb name={row.name} photos={photosOf(row._id)} size={68} radius={16} />}
        onOpen={() => navigation.navigate('SalonDetails', { branchId: row._id })} />
    ) : (
      <FavoriteCard {...common} name={barberName(row)} detail={barberSkills(row)} hint="Opens the salon with this barber chosen"
        picture={<BarberAvatar name={barberName(row)} photo={barberPhoto(row)} size={68} />} onOpen={() => openBarber(row)} />
    );
  };

  const message = (title, text, action, onPress) => (
    <View style={styles.message}>
      <Text style={styles.messageTitle}>{title}</Text>
      <Text style={styles.messageText}>{text}</Text>
      <Pressable style={styles.button} onPress={onPress} accessibilityRole="button">
        <Text style={styles.buttonText}>{action}</Text>
      </Pressable>
    </View>
  );
  let empty = message(`No saved ${TABS[tab].title.toLowerCase()} yet`, TABS[tab].empty, 'Find a salon', () => navigation.navigate('ExploreHome'));
  if (loading) empty = <ActivityIndicator style={styles.message} size="large" color={Colors.secondary} />;
  else if (error) empty = message('Favourites could not be loaded', error, 'Try again', () => load(tab));

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable style={styles.back} accessibilityRole="button" accessibilityLabel="Go back"
          onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('ExploreHome'))}>
          <Ionicons name="arrow-back" size={22} color={Colors.primary} />
        </Pressable>
        <Text style={styles.title} accessibilityRole="header">Favourites</Text>
      </View>
      <View style={styles.tabs} accessibilityRole="tablist">
        {Object.keys(TABS).map(kind => (
          <Pressable key={kind} style={[styles.tab, tab === kind && styles.tabOn]} onPress={() => setTab(kind)}
            accessibilityRole="tab" accessibilityState={{ selected: tab === kind }}>
            <Text style={[styles.tabText, tab === kind && styles.tabTextOn]} numberOfLines={1} maxFontSizeMultiplier={1.4}>
              {TABS[kind].title}{shown(kind).rows.length ? ` (${shown(kind).rows.length})` : ''}
            </Text>
          </Pressable>
        ))}
      </View>
      <FlatList data={rows} onViewableItemsChanged={onVisiblePhotos} keyExtractor={row => String(row.favoriteId || row[tab]._id)} renderItem={renderItem}
        contentContainerStyle={styles.list} ListEmptyComponent={empty}
        ListHeaderComponent={error && rows.length ? <Text style={styles.stale}>Not refreshed: {error}</Text> : null}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={Colors.secondary} colors={[Colors.secondary]} />} />
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 14 },
  back: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.surface },
  title: { flex: 1, fontSize: 25, fontWeight: '700', fontFamily: 'serif', color: Colors.text },
  tabs: { flexDirection: 'row', marginHorizontal: 20, padding: 4, borderRadius: 16, backgroundColor: Colors.surfaceSecondary },
  tab: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  tabOn: { backgroundColor: Colors.primary },
  tabText: { fontSize: 15, fontWeight: '600', color: Colors.text },
  tabTextOn: { color: Colors.accent },
  list: { flexGrow: 1, gap: 10, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 28 },
  card: { flexDirection: 'row', alignItems: 'center', borderRadius: 20, backgroundColor: Colors.surface },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12, borderRadius: 20 },
  pressed: { opacity: 0.7 },
  text: { flex: 1, gap: 3 },
  name: { fontSize: 16, fontWeight: '700', color: Colors.text },
  detail: { fontSize: 13, lineHeight: 18, color: Colors.textSecondary },
  rating: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  heart: { width: 54, height: 54, alignItems: 'center', justifyContent: 'center' },
  stale: { fontSize: 13, lineHeight: 19, color: Colors.textSecondary },
  message: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 20 },
  messageTitle: { fontSize: 18, fontWeight: '700', textAlign: 'center', color: Colors.text },
  messageText: { fontSize: 15, lineHeight: 22, textAlign: 'center', color: Colors.textSecondary },
  button: { minHeight: 50, marginTop: 8, paddingHorizontal: 24, justifyContent: 'center', borderRadius: 16, backgroundColor: Colors.primary },
  buttonText: { fontSize: 15, fontWeight: '700', color: Colors.accent },
});

export default FavoritesScreen;
