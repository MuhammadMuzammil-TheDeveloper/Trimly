import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, BackHandler, Pressable, RefreshControl, ScrollView, StatusBar, StyleSheet, Text, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { bk } from '../../../constants/bookingTheme';
import BookingHeader from '../../../components/Customer/booking/BookingHeader';
import { SegmentedTabs } from '../../../components/ui/Controls';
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
import { friendlyMessage, toast } from '../../../utils/toast';

const rupees = value => `Rs. ${(Number(value) || 0).toLocaleString()}`;

function ServiceRow({ service, selected, onPress }) {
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
        color={selected ? bk.c.gold : bk.c.muted} />
    </Pressable>
  );
}

// A salon fact that can be tapped to see more of it.
function Tile({ icon, value, label, onPress, accessibilityLabel }) {
  return (
    <Pressable style={({ pressed }) => [styles.tile, pressed && styles.tilePressed]} onPress={onPress}
      accessibilityRole="button" accessibilityLabel={accessibilityLabel}>
      <Ionicons name={icon} size={20} color={bk.c.gold} />
      <Text style={styles.tileValue} numberOfLines={1} maxFontSizeMultiplier={1.3}>{value}</Text>
      <Text style={styles.detail} numberOfLines={1} maxFontSizeMultiplier={1.3}>{label}</Text>
    </Pressable>
  );
}

function Notice({ text, action, onPress }) {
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
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [reviewList, setReviewList] = useState(null);
  const [reminding, setReminding] = useState('');
  const [tab, setTab] = useState('about');
  // Barbers are chosen on the booking screen. A suggested barber is still passed on to it.
  const preselectBarberId = suggestedBarberId;
  // The salon first, then its services as their own screen. A suggested service opens there.
  const [step, setStep] = useState(preselectServiceId ? 'services' : 'salon');
  const choosing = step === 'services';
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
      if (keep) toast.warning(friendlyMessage(text, "Couldn't refresh this salon."));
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

  const remindMe = async (barberId) => {
    if (reminding || !account || !useAuthStore.getState().token ||
        accountOf(useAuthStore.getState()) !== account ||
        !navigation.isFocused()) return;
    const current = () => accountOf(useAuthStore.getState()) === account && navigation.isFocused();
    setReminding(barberId);
    try {
      const response = await bookingService.remindWhenBreakEnds(barberId, useAuthStore.getState().token);
      if (response?.success !== true) throw new Error('Please try again.');
      if (current()) toast.success("We'll tell you when the barber is back.");
    } catch (failure) {
      if (current()) {
        toast.error(friendlyMessage(failure, "Couldn't set the reminder. Please try again."));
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

  // The Android back button returns from the services to the salon before leaving it.
  useEffect(() => {
    if (!choosing || !BackHandler) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!navigation.isFocused()) return false;
      setStep('salon');
      return true;
    });
    return () => sub.remove();
  }, [choosing]);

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

  if (choosing) {
    return (
      <View style={styles.container}>
        <StatusBar barStyle="dark-content" backgroundColor={bk.c.background} />
        <BookingHeader title="Choose your services" step={1} onBack={() => setStep('salon')} />
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.list}>
          <Text style={styles.detail}>{salon.name}</Text>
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
        </ScrollView>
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
  }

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
          <Text style={[styles.openState, salon.isOpen ? styles.open : styles.closed]}>{salon.isOpen ? 'Open' : 'Closed'}</Text>
          <View style={styles.address}>
            <Ionicons name="location-outline" size={18} color={styles.detail.color} />
            <Text style={[styles.body, styles.flex]}>{salonAddress(salon)}</Text>
          </View>
        </View>

        <View style={styles.tiles}>
          <Tile icon="star" value={salon.ratingCount ? Number(salon.avgRating || 0).toFixed(1) : 'New'}
            label={salon.ratingCount ? `${salon.ratingCount} ${salon.ratingCount === 1 ? 'review' : 'reviews'}` : 'No reviews'}
            accessibilityLabel={`Salon reviews: ${ratingLabel(salon.avgRating, salon.ratingCount)}`}
            onPress={() => setReviewList({ kind: 'salon', id: branchId, title: salon.name, branchId, account })} />
          <Tile icon="cut-outline" value={String(services.length)} label={services.length === 1 ? 'Service' : 'Services'}
            accessibilityLabel={`Choose from ${services.length} services`}
            onPress={() => services.length && setStep('services')} />
          <Tile icon="people-outline" value={team.loading ? '…' : String(team.barbers.length)}
            label={team.barbers.length === 1 ? 'Barber' : 'Barbers'}
            accessibilityLabel="Show the barbers" onPress={() => setTab('barbers')} />
        </View>

        <View style={styles.section}>
          <SegmentedTabs options={[{ key: 'about', label: 'About' }, { key: 'barbers', label: 'Barbers' }]}
            value={tab} onChange={setTab} />

          {tab === 'about' && (
            <View style={styles.about}>
              <Ionicons name="cut" size={20} color={bk.c.gold} />
              <Text style={styles.aboutTitle}>Welcome to {salon.name}</Text>
              <View style={styles.rule} />
              <Text style={styles.aboutText}>
                {salon.description?.trim() || 'Sit back, relax and leave the styling to us. Pick your services and book a time that suits you.'}
              </Text>
            </View>
          )}

          {tab === 'barbers' && groups.map(group => (
            <View key={group.key} style={styles.group}>
              <Text style={styles.groupTitle}>{group.title}</Text>
              {group.rows.map(row => {
                const id = String(row._id);
                return (
                  <BarberCard key={id} barber={row}
                    saved={savedBarbers.has(id)} saving={savedBarbers.isBusy(id)} onSave={() => savedBarbers.toggle(id)}
                    onReviews={() => setReviewList({ kind: 'barber', id, title: barberName(row), branchId, account })}
                    reminding={reminding === id} onRemind={() => remindMe(id)} />
                );
              })}
            </View>
          ))}
          {tab === 'barbers' && !groups.length && (team.loading ? <ActivityIndicator style={styles.group} color={styles.gold.color} />
            : team.error ? <Notice text={team.error} action="Load the team again" onPress={loadTeam} />
              : <Notice text="No barber is taking bookings here right now." />)}
        </View>
      </ScrollView>
      {back}

      {!!account && !!token && reviewList?.account === account && reviewList.branchId === branchId && (
        <ReviewList key={reviewList.kind + reviewList.id} kind={reviewList.kind} id={reviewList.id}
          title={reviewList.title || 'Reviews'} account={account} close={() => setReviewList(null)} />
      )}

      <View style={styles.salonBar}>
        {services.length > 0 ? (
          <Text style={[styles.barText, styles.centred]}>
            {services.length} {services.length === 1 ? 'service' : 'services'}, from {rupees(Math.min(...services.map(service => Number(service.price) || 0)))}
          </Text>
        ) : <Text style={[styles.barText, styles.centred]}>This salon has not listed any services yet, so it cannot be booked.</Text>}
        <Pressable style={({ pressed }) => [styles.button, styles.salonButton, !services.length && styles.buttonOff, pressed && styles.pressed]}
          onPress={() => setStep('services')} disabled={!services.length} accessibilityRole="button"
          accessibilityState={{ disabled: !services.length }}>
          <Text style={[styles.buttonText, styles.salonButtonText]}>
            {selectedServices.length ? `View selected services (${selectedServices.length})` : 'Book services'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
};

const { c, spacing: p, radius: r, minTouchSize } = bk;
const styles = StyleSheet.create({
  container: bk.screen,
  flex: { flex: 1 },
  scroll: { paddingBottom: p.xl },
  state: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: p.md, padding: p.xl, backgroundColor: c.background },
  centred: { textAlign: 'center' },
  pressed: bk.pressed,
  round: { width: minTouchSize, height: minTouchSize, borderRadius: r.pill, alignItems: 'center', justifyContent: 'center' },
  back: { position: 'absolute', left: p.lg, backgroundColor: c.scrim },
  backIcon: { color: c.onPhoto },
  gold: { color: c.gold },
  saved: { color: c.danger },
  list: bk.content,
  salonBar: { ...bk.footer, gap: p.sm },
  intro: { ...bk.card, marginTop: -24, marginHorizontal: p.md, padding: p.lg, gap: p.sm },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: p.sm },
  name: { ...bk.title, fontSize: 20, lineHeight: 26, flex: 1 },
  save: { backgroundColor: c.raised },
  openState: { ...bk.type.caption, paddingHorizontal: p.md, paddingVertical: p.xs, borderRadius: r.pill, overflow: 'hidden', alignSelf: 'flex-start' },
  open: { color: c.onSuccess, backgroundColor: c.success },
  closed: { color: c.onError, backgroundColor: c.error },
  address: { flexDirection: 'row', gap: p.sm },
  body: { ...bk.body, fontSize: 14, lineHeight: 20 },
  detail: bk.muted,
  section: { paddingHorizontal: p.md, paddingTop: p.lg, gap: p.sm },
  sectionTitle: bk.title,
  group: { gap: p.sm, marginTop: p.sm },
  groupTitle: { ...bk.label, color: c.muted },
  serviceList: { gap: p.sm },
  service: { ...bk.card, flexDirection: 'row', alignItems: 'center', gap: p.md, minHeight: 72,
    paddingHorizontal: p.lg, paddingVertical: p.md },
  serviceSelected: bk.chosen,
  serviceName: bk.label,
  price: { ...bk.price, maxWidth: '40%', textAlign: 'right' },
  tiles: { flexDirection: 'row', gap: p.sm, paddingHorizontal: p.md, paddingTop: p.md },
  tile: { ...bk.card, flex: 1, alignItems: 'center', paddingVertical: p.md, paddingHorizontal: p.xs, gap: 2 },
  tilePressed: { opacity: 0.68, borderColor: c.gold },
  tileValue: { ...bk.label, fontSize: 15, lineHeight: 20 },
  about: { ...bk.card, marginTop: p.sm, paddingVertical: p.xl, paddingHorizontal: p.lg, alignItems: 'center', gap: p.sm },
  aboutTitle: { ...bk.heading, fontSize: 17, lineHeight: 23, fontFamily: 'serif', textAlign: 'center' },
  rule: { width: 48, height: 3, borderRadius: 2, backgroundColor: c.gold },
  aboutText: { ...bk.type.body, fontSize: 14, lineHeight: 22, color: c.muted, textAlign: 'center' },
  noticeBox: { ...bk.card, marginTop: p.sm, padding: p.lg, gap: p.sm },
  noticeButton: { minHeight: minTouchSize, justifyContent: 'center' },
  noticeAction: { ...bk.link, textDecorationLine: 'underline' },
  bar: { ...bk.footer, flexDirection: 'row', alignItems: 'center' },
  total: bk.heading,
  barText: bk.muted,
  button: bk.primary,
  // Smaller than the step buttons, but still an easy tap.
  salonButton: { alignSelf: 'center', minWidth: '60%', minHeight: 44, paddingVertical: p.sm },
  salonButtonText: { fontSize: 14, lineHeight: 20 },
  barButton: { minWidth: '40%', maxWidth: '50%' },
  barButtonText: { textAlign: 'center' },
  buttonOff: bk.off,
  buttonText: bk.primaryText,
});

export default SalonDetailsScreen;
