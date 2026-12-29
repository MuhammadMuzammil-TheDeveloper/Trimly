import React, { useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { bk, press } from '../../constants/bookingTheme';
import SalonThumb from './SalonThumb';
import { SegmentedTabs } from '../ui/Controls';
import bookingService from '../../services/bookingService';
import useAuthStore from '../../store/useAuthStore';
import { friendlyMessage, toast } from '../../utils/toast';
import ToastHost from '../../components/shared/ToastHost';

// The server explains each pick as "Recommended because …". On a card only the reason itself is shown.
const reasonOf = why => {
  const text = String(why || '').replace(/^recommended because\s+/i, '');
  return text ? text[0].toUpperCase() + text.slice(1) : '';
};

const Reason = ({ why }) => (why ? (
  <View style={styles.reason}>
    <Ionicons name="thumbs-up-outline" size={12} color={bk.c.goldSoft} />
    <Text style={styles.reasonText} numberOfLines={2}>{reasonOf(why)}</Text>
  </View>
) : null);

const Rating = ({ rating, match }) => (
  <View style={styles.line}>
    <Ionicons name="star" size={12} color={bk.c.gold} />
    <Text style={styles.rating}>{rating}</Text>
    {!!match && <Text style={styles.match}>{match}</Text>}
  </View>
);

// P4-36: the full list behind Explore's "Recommended for you" entry.
// Opening a salon never books anything; booking rules stay in the booking screens.
export default function RecommendationsPanel({ visible, result, onClose, onOpenSalon, photosOf = () => [] }) {
  const { view, loading, error, reload } = result;
  const reminding = useRef(false);
  const [remindingId, setRemindingId] = useState('');
  const [chosen, setChosen] = useState('salons');

  // One kind of pick at a time. Only kinds that have something are offered.
  const tabs = [
    { key: 'salons', label: 'Salons', count: view?.salons.length },
    { key: 'barbers', label: 'Barbers', count: view?.groups.length },
    { key: 'services', label: 'Services', count: view?.services.length },
  ].filter(item => item.count);
  const tab = tabs.some(item => item.key === chosen) ? chosen : tabs[0]?.key;

  const remind = async (barber) => {
    const token = useAuthStore.getState().token;
    if (reminding.current || !token) return;
    reminding.current = true;
    setRemindingId(barber.barberId);
    try {
      const response = await bookingService.remindWhenBreakEnds(barber.barberId, token);
      if (useAuthStore.getState().token !== token) return;
      if (response?.success !== true) throw new Error('not saved');
      toast.success(`We'll tell you when ${barber.name} is back.`);
    } catch (failure) {
      if (useAuthStore.getState().token !== token) return;
      toast.error(friendlyMessage(failure, "Couldn't set the reminder. Please try again."));
      reload();
    } finally {
      reminding.current = false;
      setRemindingId('');
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.fill}>
        <View style={styles.bar}>
          <Pressable style={press(styles.back)} accessibilityRole="button" accessibilityLabel="Close" hitSlop={8}
            onPress={onClose}>
            <Ionicons name="chevron-back" size={20} color={bk.c.text} />
          </Pressable>
          <View style={styles.flex}>
            <Text style={styles.heading} accessibilityRole="header">{view?.title || 'Recommended for you'}</Text>
            {!!view?.subtitle && <Text style={styles.muted}>{view.subtitle}</Text>}
          </View>
        </View>
        {!error && tabs.length > 1 && (
          <View style={styles.tabs}>
            <SegmentedTabs options={tabs} value={tab} onChange={setChosen} />
          </View>
        )}

        <ScrollView key={tab} contentContainerStyle={styles.body}>
          {loading && !view ? (
            <View style={styles.state}>
              <ActivityIndicator color={bk.c.gold} />
              <Text style={styles.muted}>Finding your matches…</Text>
            </View>
          ) : error ? (
            <Pressable accessibilityRole="button" onPress={reload} style={press(styles.state)}>
              <Ionicons name="refresh" size={22} color={bk.c.goldSoft} />
              <Text style={styles.muted}>{error} Tap to retry.</Text>
            </Pressable>
          ) : !view ? (
            <View style={styles.state}>
              <Ionicons name="sparkles-outline" size={22} color={bk.c.goldSoft} />
              <Text style={styles.muted}>No recommendations yet. Explore salons on the map.</Text>
            </View>
          ) : tab === 'salons' ? (
            view.salons.map(item => (
              <Pressable key={item.key} style={press([styles.card, styles.row])} accessibilityRole="button"
                onPress={() => onOpenSalon({ branchId: item.salonId })}>
                <SalonThumb name={item.name} photos={photosOf(item.salonId)} size={72} />
                <View style={styles.flex}>
                  <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
                  {!!item.place && <Text style={styles.small} numberOfLines={1}>{item.place}</Text>}
                  <Rating rating={item.rating} match={item.match} />
                  <Reason why={item.why} />
                </View>
                <Ionicons name="chevron-forward" size={16} color={bk.c.muted} />
              </Pressable>
            ))
          ) : tab === 'barbers' ? (
            view.groups.map(group => (
              <View key={group.key} style={styles.group}>
                <Text style={styles.groupTitle} accessibilityRole="header">{group.title}</Text>
                {group.items.map(barber => (
                  <View key={barber.key} style={styles.card}>
                    <Pressable style={press(styles.row)} accessibilityRole="button"
                      accessibilityLabel={`${barber.name}, ${barber.label}. Open ${barber.salonName}`}
                      onPress={() => onOpenSalon({ branchId: barber.salonId,
                        preselectBarberId: barber.bookable ? barber.barberId : undefined })}>
                      {barber.photo
                        ? <Image source={{ uri: barber.photo }} style={styles.avatar} />
                        : <View style={[styles.avatar, styles.avatarEmpty]}><Ionicons name="person" size={22} color={bk.c.goldSoft} /></View>}
                      <View style={styles.flex}>
                        <Text style={styles.name} numberOfLines={1}>{barber.name}</Text>
                        <Text style={styles.small} numberOfLines={1}>{barber.salonName}</Text>
                        <Rating rating={barber.rating} match={barber.match} />
                        <View style={styles.line}>
                          <View style={[styles.dot, barber.bookable ? styles.dotOn : styles.dotOff]} />
                          <Text style={styles.status} numberOfLines={2}>{barber.label}</Text>
                        </View>
                        <Reason why={barber.why} />
                      </View>
                      <Text style={[styles.action, !barber.bookable && styles.actionQuiet]}>
                        {barber.bookable ? 'Book' : 'View'}
                      </Text>
                    </Pressable>
                    {barber.canRemind && (
                      <Pressable accessibilityRole="button" disabled={!!remindingId}
                        onPress={() => remind(barber)} style={press(styles.link)}>
                        <Ionicons name="notifications-outline" size={14} color={bk.c.goldSoft} />
                        <Text style={styles.linkText}>{remindingId === barber.barberId ? 'Saving…' : 'Remind me when back'}</Text>
                      </Pressable>
                    )}
                  </View>
                ))}
              </View>
            ))
          ) : (
            view.services.map(item => (
              <Pressable key={item.key} style={press([styles.card, styles.row])} accessibilityRole="button"
                accessibilityLabel={`${item.name} at ${item.salonName}. Open salon`}
                onPress={() => onOpenSalon({ branchId: item.salonId, preselectServiceId: item.serviceId })}>
                <SalonThumb name={item.salonName} photos={photosOf(item.salonId)} size={60} />
                <View style={styles.flex}>
                  <Text style={styles.name} numberOfLines={2}>{item.name}</Text>
                  <Text style={styles.small} numberOfLines={1}>
                    {[item.salonName, item.duration ? `${item.duration} min` : ''].filter(Boolean).join(' · ')}
                  </Text>
                  <Text style={styles.price}>Rs. {Number(item.price).toLocaleString()}</Text>
                  {!!item.match && <Text style={styles.match}>{item.match}</Text>}
                  <Reason why={item.why} />
                </View>
                <Text style={styles.action}>Book</Text>
              </Pressable>
            ))
          )}
        </ScrollView>
      </SafeAreaView>
      <ToastHost />
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { ...bk.screen },
  flex: { flex: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: bk.spacing.md, paddingHorizontal: bk.spacing.lg,
    paddingVertical: bk.spacing.md },
  back: { width: 40, height: 40, borderRadius: bk.radius.pill, alignItems: 'center', justifyContent: 'center',
    backgroundColor: bk.c.surface, borderWidth: 1, borderColor: bk.c.border },
  heading: { ...bk.title, fontSize: 19, lineHeight: 25 },
  muted: { ...bk.muted, fontSize: 12, lineHeight: 17 },
  tabs: { paddingHorizontal: bk.spacing.lg, paddingBottom: bk.spacing.sm },
  body: { paddingHorizontal: bk.spacing.lg, paddingTop: bk.spacing.sm, paddingBottom: bk.spacing.xxl, gap: bk.spacing.md },
  state: { alignItems: 'center', gap: bk.spacing.sm, padding: bk.spacing.xl },
  card: { ...bk.card, padding: bk.spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: bk.spacing.md },
  group: { gap: bk.spacing.sm },
  groupTitle: { ...bk.label, fontSize: 13 },
  name: { ...bk.label, fontSize: 14, lineHeight: 19 },
  small: { ...bk.muted, fontSize: 12, lineHeight: 17 },
  line: { flexDirection: 'row', alignItems: 'center', gap: bk.spacing.xs, marginTop: 2 },
  rating: { ...bk.muted, fontSize: 12, color: bk.c.text },
  match: { ...bk.muted, fontSize: 11, color: bk.c.goldSoft, marginLeft: bk.spacing.xs },
  price: { ...bk.price, fontSize: 14, marginTop: 2 },
  reason: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 6 },
  reasonText: { ...bk.muted, flex: 1, fontSize: 11, lineHeight: 16 },
  avatar: { width: 56, height: 56, borderRadius: bk.radius.pill },
  avatarEmpty: { backgroundColor: bk.c.raised, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 7, height: 7, borderRadius: 4 },
  dotOn: { backgroundColor: bk.c.success },
  dotOff: { backgroundColor: bk.c.warning },
  status: { ...bk.muted, flex: 1, fontSize: 11, color: bk.c.text },
  action: { ...bk.label, fontSize: 12, lineHeight: 16, color: bk.c.onGold, backgroundColor: bk.c.fill, overflow: 'hidden',
    paddingHorizontal: bk.spacing.md, paddingVertical: bk.spacing.sm, borderRadius: bk.radius.pill },
  actionQuiet: { backgroundColor: bk.c.raised, color: bk.c.goldSoft },
  link: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 40,
    marginTop: bk.spacing.sm, borderTopWidth: 1, borderColor: bk.c.border },
  linkText: { ...bk.link, fontSize: 12 },
});
