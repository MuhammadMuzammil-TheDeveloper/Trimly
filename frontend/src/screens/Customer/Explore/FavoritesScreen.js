import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, FlatList, Pressable, RefreshControl, StatusBar, Text, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { ScreenHeader } from '../../../components/ui/Surfaces';
import { SegmentedTabs } from '../../../components/ui/Controls';

import { Feedback, readState } from '../../../components/ui/Feedback';
import { useThemedStyles } from '../../../theme/useTheme';
import { BarberAvatar, barberName, barberPhoto, barberSkills } from '../../../components/Customer/BarberCard';
import SalonThumb from '../../../components/Customer/SalonThumb';
import useSalonPhotos from '../../../hooks/useSalonPhotos';
import favoriteService from '../../../services/favoriteService';
import useAuthStore from '../../../store/useAuthStore';
import { accountOf, idOf } from '../../../utils/bookingUtils';
import { ratingLabel } from '../../../utils/recommendations';
import { messageOf } from '../../../utils/responseUtils';
import { salonPlace } from '../../../utils/salonMap';
import { friendlyMessage, toast } from '../../../utils/toast';

const TABS = {
  salon: { title: 'Salons', read: 'getFavoriteSalons', remove: 'removeFavoriteSalon',
    empty: 'Tap the heart on a salon and it will be kept here.' },
  barber: { title: 'Barbers', read: 'getFavoriteBarbers', remove: 'removeFavoriteBarber',
    empty: 'Tap the heart beside a barber on a salon’s page and they will be kept here.' },
};
const START = { account: '', rows: [], loading: true, error: '' };

// One saved salon or barber. The heart is a separate control beside the card's main press.
function FavoriteCard({ name, detail, rating, picture, hint, onOpen, removing, onRemove }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.card}>
      <Pressable style={({ pressed }) => [styles.main, pressed && styles.pressed]} onPress={onOpen} accessibilityRole="button"
        accessibilityLabel={[name, detail, rating].filter(Boolean).join(', ')} accessibilityHint={hint}>
        {picture}
        <View style={styles.text}>
          <Text style={styles.name} numberOfLines={2}>{name}</Text>
          {!!detail && <Text style={styles.detail} numberOfLines={2}>{detail}</Text>}
          <View style={styles.rating}>
            <Ionicons name="star" size={13} color={styles.gold.color} />
            <Text style={styles.detail}>{rating}</Text>
          </View>
        </View>
      </Pressable>
      <Pressable style={({ pressed }) => [styles.heart, pressed && styles.pressed]} onPress={onRemove} disabled={removing} accessibilityRole="button"
        accessibilityState={{ busy: removing }} accessibilityLabel={`Remove from favourites: ${name}`}>
        {removing ? <ActivityIndicator size="small" color={styles.gold.color} /> : <Ionicons name="heart" size={22} color={styles.saved.color} />}
      </Pressable>
    </View>
  );
}

const FavoritesScreen = ({ navigation }) => {
  const styles = useThemedStyles(makeStyles);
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
        toast.error(friendlyMessage(error, "Couldn't remove it. Please try again."));
      }
    } finally {
      sending.current.delete(id);
      setRemoving([...sending.current]);
    }
  };

  const openBarber = (barber) => {
    const branchId = idOf(barber.currentBranchId);
    if (branchId) navigation.navigate('SalonDetails', { branchId, preselectBarberId: barber._id });
    else toast.info('This barber is not working at a salon on Trimly right now.');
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

  const state = readState({ loading, error, empty: !rows.length, keepData: !!rows.length });
  const failed = state === 'error';
  const empty = <Feedback state={state} size="large" color={styles.gold.color}
    styles={{ container: styles.message, title: styles.messageTitle, message: styles.messageText,
      button: styles.button, label: styles.buttonText }}
    title={loading ? undefined : failed ? 'Favourites could not be loaded' : `No saved ${TABS[tab].title.toLowerCase()} yet`}
    message={loading ? undefined : failed ? error : TABS[tab].empty}
    action={failed ? 'Try again' : 'Find a salon'}
    onAction={failed ? () => load(tab) : () => navigation.navigate('ExploreHome')} />;

  const options = Object.keys(TABS).map(key => {
    const count = shown(key).rows.length;
    return { key, label: TABS[key].title + (count ? ' (' + count + ')' : '') };
  });

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" backgroundColor={styles.ink.color} />
      <ScreenHeader title="Favourites" actions={
        <Pressable style={({ pressed }) => [styles.back, pressed && styles.pressed]}
          accessibilityRole="button" accessibilityLabel="Go back"
          onPress={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('ExploreHome'))}>
          <Ionicons name="close" size={23} color={styles.buttonText.color} />
        </Pressable>
      }>
        <SegmentedTabs options={options} value={tab} onChange={setTab} />
      </ScreenHeader>
      <FlatList data={rows} onViewableItemsChanged={onVisiblePhotos} keyExtractor={row => String(row.favoriteId || row[tab]._id)} renderItem={renderItem}
        contentContainerStyle={styles.list} ListEmptyComponent={empty}
        ListHeaderComponent={state === 'stale' ? <Text style={styles.stale}>Not refreshed: {error}</Text> : null}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={styles.gold.color} colors={[styles.gold.color]} />} />
    </View>
  );
};

const makeStyles = ({ colors: c, typography: t, luxury, radius: r, spacing: p, minTouchSize }) => ({
  screen: { flex: 1, backgroundColor: luxury.canvas },
  back: { width: minTouchSize, height: minTouchSize, alignItems: 'center', justifyContent: 'center' },
  list: { flexGrow: 1, gap: p.md, padding: p.lg, paddingBottom: p.xl },
  card: { ...luxury.panel, flexDirection: 'row', alignItems: 'center', borderRadius: r.card, backgroundColor: luxury.paper },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: p.md, padding: p.md, paddingRight: 0 },
  pressed: { opacity: 0.64 },
  text: { flex: 1, gap: p.xs },
  name: { ...t.subheading, color: c.onCard },
  detail: { ...t.caption, color: c.onCardMuted, flexShrink: 1 },
  rating: { flexDirection: 'row', alignItems: 'center', gap: p.xs },
  heart: { width: minTouchSize, height: minTouchSize, alignItems: 'center', justifyContent: 'center' },
  saved: { color: c.favourite },
  gold: { color: c.goldOnCard },
  ink: { color: c.chrome },
  stale: { ...t.caption, color: c.onError, backgroundColor: c.error, borderRadius: r.md, padding: p.md },
  message: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: p.sm, padding: p.lg },
  messageTitle: { ...t.subheading, textAlign: 'center', color: c.onCard },
  messageText: { ...t.body, textAlign: 'center', color: c.onCardMuted },
  button: { minHeight: minTouchSize, marginTop: p.sm, paddingHorizontal: p.xl, justifyContent: 'center', borderRadius: r.pill, backgroundColor: c.action },
  buttonText: { ...t.label, color: c.onAction },
});

export default FavoritesScreen;
