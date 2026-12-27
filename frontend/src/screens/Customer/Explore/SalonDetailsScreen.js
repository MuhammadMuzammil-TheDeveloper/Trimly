import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StatusBar, Text, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useThemedStyles } from '../../../theme/useTheme';
import salonService from '../../../services/salonService';
import bookingService, { rankBarbers } from '../../../services/bookingService';
import BarberCard, { barberName } from '../../../components/Customer/BarberCard';
import SalonGallery from '../../../components/Customer/SalonGallery';
import ReviewList from '../../../components/shared/ReviewList';
import useFavorites from '../../../hooks/useFavorites';
import { rememberPhotos } from '../../../hooks/useSalonPhotos';
import useAuthStore from '../../../store/useAuthStore';
import { accountOf } from '../../../utils/bookingUtils';
import formatDuration from '../../../utils/formatDuration';
import { GROUPS, ratingLabel } from '../../../utils/recommendations';
import { messageOf } from '../../../utils/responseUtils';
import { publicPhotos, salonAddress } from '../../../utils/salonMap';

const SALON_TYPES = { MEN: 'For men', WOMEN: 'For women', UNISEX: 'For men and women' };
const rupees = value => `Rs. ${(Number(value) || 0).toLocaleString()}`;

function ServiceRow({ service, selected, onPress }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <Pressable style={({ pressed }) => [styles.service, selected && styles.serviceSelected, pressed && styles.pressed]} onPress={onPress} accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={`${service.name}, ${rupees(service.price)}, ${formatDuration(service.durationMinutes)}`}>
      <View style={styles.flex}>
        <Text style={styles.serviceName}>{service.name}</Text>
        {!!service.description && <Text style={styles.detail}>{service.description}</Text>}
        <Text style={styles.detail}>{formatDuration(service.durationMinutes)}</Text>
      </View>
      <Text style={styles.price}>{rupees(service.price)}</Text>
      <Ionicons name={selected ? 'checkmark-circle' : 'add-circle-outline'} size={27}
        color={selected ? styles.name.color : styles.detail.color} />
    </Pressable>
  );
}

function Notice({ text, action, onPress }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.noticeBox}>
      <Text style={styles.body}>{text}</Text>
      {!!action && (
        <Pressable style={({ pressed }) => [styles.noticeButton, pressed && styles.pressed]} onPress={onPress} accessibilityRole="button">
          <Text style={styles.noticeAction}>{action}</Text>
        </Pressable>
      )}
    </View>
  );
}

const SalonDetailsScreen = ({ navigation, route }) => {
  const styles = useThemedStyles(makeStyles);
  const { branchId, preselectServiceId, preselectBarberId: suggestedBarberId } = route.params || {};
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const account = useAuthStore(accountOf);
  const token = useAuthStore((state) => state.token);
  const savedSalons = useFavorites('salon', focused);
  const savedBarbers = useFavorites('barber', focused);

  // P4-36: a recommended service is selected once, only if this salon still offers it.
  const preselected = useRef(false);
  const [salon, setSalon] = useState(null);
  const [services, setServices] = useState([]);
  const [selectedServices, setSelectedServices] = useState([]);
  const [team, setTeam] = useState({ barbers: [], loading: true, error: '' });
  // The booking screen applies this choice only if the barber is still bookable.
  const [preselectBarberId, setPreselectBarberId] = useState(suggestedBarberId);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [reviewList, setReviewList] = useState(null);
  const [reminding, setReminding] = useState('');
  const reading = useRef(0);
  const readingTeam = useRef(0);

  // A barber problem never hides the salon, and is never shown as an empty team.
  const loadTeam = useCallback(async () => {
    const number = ++readingTeam.current;
    const current = () => number === readingTeam.current && accountOf(useAuthStore.getState()) === account;
    const key = useAuthStore.getState().token;
    setTeam(previous => ({ ...previous, loading: true, error: '' }));
    try {
      const [reply, ranked] = await Promise.all([
        salonService.getSalonBarbers(branchId, key),
        // Breaks and leave come from the ranking. Without it the bookable barbers are still shown.
        bookingService.getRecommendedBarbers(branchId, key).catch(() => null),
      ]);
      if (current()) {
        setTeam({ barbers: rankBarbers(Array.isArray(reply) ? reply : reply?.barbers, ranked?.groups, branchId), loading: false, error: '' });
      }
    } catch (failure) {
      if (current()) setTeam({ barbers: [], loading: false, error: messageOf(failure, 'The team could not be loaded.') });
    }
  }, [branchId, account]);

  const load = useCallback(async (keep = false) => {
    const number = ++reading.current;
    const current = () => number === reading.current && accountOf(useAuthStore.getState()) === account;
    const key = useAuthStore.getState().token;
    if (!branchId || !account || !key) {
      setError(!branchId ? 'This salon link is incomplete.' : 'Please sign in to see this salon.');
      setLoading(false);
      return;
    }
    if (!keep) {
      setLoading(true);
      setSalon(null);
      setServices([]);
      setSelectedServices([]);
    }
    setError('');
    loadTeam();
    try {
      const [salonData, serviceData] = await Promise.all([
        salonService.getSalonDetails(branchId, key),
        salonService.getSalonServices(branchId, key),
      ]);
      if (!current()) return;
      if (!salonData) throw new Error('This salon is no longer available.');
      const activeServices = Array.isArray(serviceData) ? serviceData.filter((service) => service.isActive === true) : [];
      rememberPhotos(branchId, salonData);
      setSalon(salonData);
      setServices(activeServices);
      if (keep) {
        // The choice survives a refresh, with today's prices and without withdrawn services.
        setSelectedServices(chosen => chosen.map(row => activeServices.find(service => service._id === row._id)).filter(Boolean));
      }
      if (preselectServiceId && !preselected.current) {
        preselected.current = true;
        const match = activeServices.find((service) => service._id === preselectServiceId);
        if (match) setSelectedServices([match]);
      }
    } catch (failure) {
      if (!current()) return;
      const text = messageOf(failure, 'Check your connection and try again.');
      if (keep) Alert.alert('Salon not refreshed', text);
      else setError(text);
    } finally {
      if (number === reading.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [branchId, account, loadTeam]);

  useEffect(() => {
    load();
    return () => { reading.current++; readingTeam.current++; };
  }, [load]);

  const groupedServices = useMemo(() => {
    const groups = new Map();
    services.forEach((service) => {
      const category = service.categoryId?.name || 'Other services';
      groups.set(category, [...(groups.get(category) || []), service]);
    });
    return [...groups];
  }, [services]);

  const totalAmount = selectedServices.reduce((total, service) => total + (Number(service.price) || 0), 0);
  const totalDuration = selectedServices.reduce((total, service) => total + (Number(service.durationMinutes) || 0), 0);
  const photos = useMemo(() => publicPhotos(salon), [salon]);

  const toggleService = service => setSelectedServices(current => (current.some(row => row._id === service._id)
    ? current.filter(row => row._id !== service._id) : [...current, service]));

  const toggleBarber = id => setPreselectBarberId(current => (current === id ? undefined : id));

  const remindMe = async (barberId) => {
    if (reminding || !account || !useAuthStore.getState().token ||
        accountOf(useAuthStore.getState()) !== account ||
        !navigation.isFocused()) return;
    const current = () => accountOf(useAuthStore.getState()) === account && navigation.isFocused();
    setReminding(barberId);
    try {
      const response = await bookingService.remindWhenBreakEnds(barberId, useAuthStore.getState().token);
      if (response?.success !== true) throw new Error('Please try again.');
      if (current()) Alert.alert('Reminder set', response.message || 'We will notify you when the barber is back.');
    } catch (failure) {
      if (current()) {
        Alert.alert('Reminder not set', messageOf(failure, 'Check your connection and try again.'));
        loadTeam();
      }
    } finally {
      setReminding('');
    }
  };

  const handleContinue = () => {
    if (selectedServices.length === 0) return;
    navigation.navigate('BookingDetails', {
      branchId,
      salon,
      selectedServices,
      totalAmount,
      totalDuration,
      ...(preselectBarberId ? { preselectBarberId } : {}),
    });
  };

  const back = (
    <Pressable style={({ pressed }) => [styles.round, styles.back, { top: insets.top + 10 }, pressed && styles.pressed]} onPress={() => navigation.goBack()}
      accessibilityRole="button" accessibilityLabel="Go back">
      <Ionicons name="arrow-back" size={22} color={styles.backIcon.color} />
    </Pressable>
  );

  if (loading || error || !salon) {
    return (
      <View style={styles.state}>
        {back}
        {loading ? (
          <>
            <ActivityIndicator size="large" color={styles.gold.color} />
            <Text style={styles.body}>Loading the salon…</Text>
          </>
        ) : (
          <>
            <Text style={styles.sectionTitle}>The salon could not be loaded</Text>
            <Text style={[styles.body, styles.centred]}>{error}</Text>
            <Pressable style={({ pressed }) => [styles.button, pressed && styles.pressed]} onPress={() => load()} accessibilityRole="button">
              <Text style={styles.buttonText}>Try again</Text>
            </Pressable>
          </>
        )}
      </View>
    );
  }

  const saved = savedSalons.has(branchId);
  const groups = GROUPS.map(group => ({ ...group, rows: team.barbers.filter(barber => barber.group === group.key) }))
    .filter(group => group.rows.length);
  const barber = team.barbers.find(row => String(row._id) === String(preselectBarberId) && row.isAvailable);
  const amenities = (Array.isArray(salon.amenities) ? salon.amenities : []).filter(item => typeof item === 'string' && item.trim());
  const facts = [SALON_TYPES[salon.salonType], ...amenities].filter(Boolean);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={styles.gold.color} colors={[styles.gold.color]}
          progressViewOffset={insets.top} onRefresh={() => { setRefreshing(true); load(true); }} />}>
        <SalonGallery key={branchId} name={salon.name} photos={photos} />

        <View style={styles.intro}>
          <View style={styles.nameLine}>
            <Text style={styles.name} accessibilityRole="header">{salon.name}</Text>
            <Pressable style={({ pressed }) => [styles.round, styles.save, pressed && styles.pressed]} onPress={() => savedSalons.toggle(branchId)} disabled={savedSalons.isBusy(branchId)}
              accessibilityRole="button" accessibilityState={{ busy: savedSalons.isBusy(branchId) }}
              accessibilityLabel={`${saved ? 'Remove from favourites' : 'Save to favourites'}: ${salon.name}`}>
              {savedSalons.isBusy(branchId) ? <ActivityIndicator size="small" color={styles.gold.color} />
                : <Ionicons name={saved ? 'heart' : 'heart-outline'} size={23} color={saved ? styles.saved.color : styles.name.color} />}
            </Pressable>
          </View>
          <View style={styles.statusLine}>
            <Text style={[styles.openState, salon.isOpen ? styles.open : styles.closed]}>{salon.isOpen ? 'Open' : 'Closed'}</Text>
            <Pressable style={({ pressed }) => [styles.reviews, pressed && styles.pressed]} accessibilityRole="button"
              accessibilityLabel={`Salon reviews: ${ratingLabel(salon.avgRating, salon.ratingCount)}`}
              onPress={() => setReviewList({ kind: 'salon', id: branchId, title: salon.name, branchId, account })}>
              <Ionicons name="star" size={16} color={styles.gold.color} />
              <Text style={styles.reviewsText}>{ratingLabel(salon.avgRating, salon.ratingCount)}</Text>
              <Ionicons name="chevron-forward" size={15} color={styles.detail.color} />
            </Pressable>
          </View>
          <View style={styles.address}>
            <Ionicons name="location-outline" size={18} color={styles.detail.color} />
            <Text style={[styles.body, styles.flex]}>{salonAddress(salon)}</Text>
          </View>
          {!!salon.description && <Text style={styles.body}>{salon.description}</Text>}
          {facts.length > 0 && <Text style={styles.detail}>{facts.join(', ')}</Text>}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">Services</Text>
          {services.length === 0 ? <Notice text="This salon has not listed any services yet, so it cannot be booked." />
            : groupedServices.map(([category, items]) => (
              <View key={category} style={styles.group}>
                {(groupedServices.length > 1 || category !== 'Other services') && <Text style={styles.groupTitle}>{category}</Text>}
                <View style={styles.serviceList}>
                  {items.map(service => (
                    <ServiceRow key={service._id} service={service} onPress={() => toggleService(service)}
                      selected={selectedServices.some(row => row._id === service._id)} />
                  ))}
                </View>
              </View>
            ))}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">Barbers</Text>
          {groups.some(group => group.rows.some(row => row.isAvailable)) && (
            <Text style={styles.body}>Choose now or when you pick a time.</Text>
          )}
          {groups.map(group => (
            <View key={group.key} style={styles.group}>
              <Text style={styles.groupTitle}>{group.title}</Text>
              {group.rows.map(row => {
                const id = String(row._id);
                return (
                  <BarberCard key={id} barber={row} chosen={row.isAvailable && id === String(preselectBarberId)} onChoose={() => toggleBarber(id)}
                    saved={savedBarbers.has(id)} saving={savedBarbers.isBusy(id)} onSave={() => savedBarbers.toggle(id)}
                    onReviews={() => setReviewList({ kind: 'barber', id, title: barberName(row), branchId, account })}
                    reminding={reminding === id} onRemind={() => remindMe(id)} />
                );
              })}
            </View>
          ))}
          {!groups.length && (team.loading ? <ActivityIndicator style={styles.group} color={styles.gold.color} />
            : team.error ? <Notice text={team.error} action="Load the team again" onPress={loadTeam} />
              : <Notice text="No barber is taking bookings here right now." />)}
        </View>
      </ScrollView>
      {back}

      {!!account && !!token && reviewList?.account === account && reviewList.branchId === branchId && (
        <ReviewList key={reviewList.kind + reviewList.id} kind={reviewList.kind} id={reviewList.id}
          title={reviewList.title || 'Reviews'} account={account} close={() => setReviewList(null)} />
      )}

      <View style={styles.bar}>
        <View style={styles.flex} accessible accessibilityLiveRegion="polite">
          {selectedServices.length ? (
            <>
              <Text style={styles.total} maxFontSizeMultiplier={1.4}>{rupees(totalAmount)}</Text>
              <Text style={styles.barText} numberOfLines={2} maxFontSizeMultiplier={1.3}>
                {selectedServices.length} {selectedServices.length === 1 ? 'service' : 'services'}, {formatDuration(totalDuration)}
                {barber ? `, with ${barberName(barber)}` : ''}
              </Text>
            </>
          ) : <Text style={styles.barText} maxFontSizeMultiplier={1.3}>Choose a service to book</Text>}
        </View>
        <Pressable style={({ pressed }) => [styles.button, styles.barButton, !selectedServices.length && styles.buttonOff, pressed && styles.pressed]} onPress={handleContinue}
          disabled={!selectedServices.length} accessibilityRole="button" accessibilityState={{ disabled: !selectedServices.length }}>
          <Text style={[styles.buttonText, styles.barButtonText]} maxFontSizeMultiplier={1.3}>Continue</Text>
        </Pressable>
      </View>
    </View>
  );
};

const makeStyles = ({ colors: c, typography: t, spacing: p, luxury, radius: r, minTouchSize }) => ({
  container: { flex: 1, backgroundColor: luxury.canvas },
  flex: { flex: 1 },
  scroll: { paddingBottom: p.xl },
  state: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: p.md, padding: p.xl, backgroundColor: luxury.canvas },
  centred: { textAlign: 'center' },
  pressed: { opacity: 0.68 },
  round: { ...luxury.panel, width: minTouchSize, height: minTouchSize, borderRadius: r.pill,
    alignItems: 'center', justifyContent: 'center', backgroundColor: luxury.paper },
  back: { position: 'absolute', left: p.lg, backgroundColor: c.photoShade },
  backIcon: { color: c.onPhoto },
  gold: { color: c.goldOnCard },
  saved: { color: c.favourite },
  intro: { marginTop: -24, padding: p.lg, marginHorizontal: p.md, gap: p.sm,
    borderRadius: r.card, backgroundColor: luxury.paper, ...luxury.raised },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: p.sm },
  name: { ...t.heading, flex: 1, color: c.onCard },
  save: { backgroundColor: c.card },
  statusLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: p.md },
  openState: { ...t.caption, paddingHorizontal: p.md, paddingVertical: p.xs, borderRadius: r.pill, overflow: 'hidden' },
  open: { color: c.onSuccess, backgroundColor: c.success },
  closed: { color: c.onError, backgroundColor: c.error },
  reviews: { flexDirection: 'row', alignItems: 'center', gap: p.xs, minHeight: minTouchSize, maxWidth: '100%' },
  reviewsText: { ...t.label, flexShrink: 1, color: c.onCard },
  address: { flexDirection: 'row', gap: p.sm },
  body: { ...t.body, color: c.onCardMuted },
  detail: { ...t.caption, color: c.onCardMuted },
  section: { paddingHorizontal: p.lg, paddingTop: p.xl, gap: p.sm },
  sectionTitle: { ...t.heading, color: c.onCard },
  group: { gap: p.sm, marginTop: p.sm },
  groupTitle: { ...t.label, color: c.onCardMuted },
  serviceList: { ...luxury.panel, borderRadius: r.card, overflow: 'hidden', backgroundColor: luxury.paper },
  service: { flexDirection: 'row', alignItems: 'center', gap: p.sm, minHeight: 72,
    paddingHorizontal: p.lg, paddingVertical: p.md, borderBottomWidth: 1, borderBottomColor: luxury.canvas },
  serviceSelected: { backgroundColor: c.card, borderStartWidth: 3, borderStartColor: luxury.gold },
  serviceName: { ...t.label, color: c.onCard },
  price: { ...t.label, maxWidth: '40%', color: c.onCard, textAlign: 'right' },
  noticeBox: { marginTop: p.sm, padding: p.lg, gap: p.sm, borderRadius: r.card, backgroundColor: luxury.paper },
  noticeButton: { minHeight: minTouchSize, justifyContent: 'center' },
  noticeAction: { ...t.label, color: c.onCard, textDecorationLine: 'underline' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: p.sm, paddingHorizontal: p.lg,
    paddingVertical: p.md, borderTopWidth: 1, borderTopColor: c.cardDivider, backgroundColor: luxury.paper },
  total: { ...t.subheading, color: c.onCard },
  barText: { ...t.caption, color: c.onCardMuted },
  button: { minHeight: minTouchSize, paddingHorizontal: p.lg, paddingVertical: p.md, borderRadius: r.pill,
    alignItems: 'center', justifyContent: 'center', backgroundColor: c.action },
  barButton: { minWidth: '40%', maxWidth: '50%' },
  barButtonText: { textAlign: 'center' },
  buttonOff: { opacity: 0.5 },
  buttonText: { ...t.label, color: c.onAction },
});

export default SalonDetailsScreen;
