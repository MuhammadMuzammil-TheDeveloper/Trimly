import React, { useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Image, Modal, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import Colors from '../../constants/Colors';
import bookingService from '../../services/bookingService';
import useAuthStore from '../../store/useAuthStore';

// P4-36: the full list behind Explore's "Recommended for you" entry.
// Opening a salon never books anything; booking rules stay in the booking screens.
export default function RecommendationsPanel({ visible, result, onClose, onOpenSalon }) {
  const { view, loading, error, reload } = result;
  const reminding = useRef(false);
  const [remindingId, setRemindingId] = useState('');

  const remind = async (barber) => {
    const token = useAuthStore.getState().token;
    if (reminding.current || !token) return;
    reminding.current = true;
    setRemindingId(barber.barberId);
    try {
      const response = await bookingService.remindWhenBreakEnds(barber.barberId, token);
      if (useAuthStore.getState().token !== token) return;
      if (response?.success !== true) throw new Error('not saved');
      Alert.alert('Reminder set', response.message || `We will tell you when ${barber.name} is back.`);
    } catch (failure) {
      if (useAuthStore.getState().token !== token) return;
      Alert.alert('Reminder not set', failure.response?.data?.error?.message ||
        failure.response?.data?.message || 'Please try again.');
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
          <View style={styles.barText}>
            <Text style={styles.heading}>{view?.title || 'Recommended for you'}</Text>
            {!!view?.subtitle && <Text style={styles.muted}>{view.subtitle}</Text>}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} onPress={onClose}>
            <Ionicons name="close" size={24} color={Colors.text} />
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.body}>
          {loading && !view ? (
            <ActivityIndicator color={Colors.secondary} style={styles.state} />
          ) : error ? (
            <Pressable accessibilityRole="button" onPress={reload} style={styles.state}>
              <Text style={styles.muted}>{error} Tap to retry.</Text>
            </Pressable>
          ) : !view ? (
            <Text style={[styles.muted, styles.state]}>No recommendations yet. Explore salons on the map.</Text>
          ) : (
            <>
              {view.groups.length > 0 && <Text style={styles.section}>Barbers</Text>}
              {view.groups.map(group => (
                <View key={group.key}>
                  <Text style={styles.group}>{group.title}</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
                    {group.items.map(barber => (
                      <View key={barber.key} style={[styles.card, !barber.bookable && styles.cardMuted]}>
                        <Pressable accessibilityRole="button"
                          accessibilityLabel={`${barber.name}, ${barber.label}. Open ${barber.salonName}`}
                          onPress={() => onOpenSalon({ branchId: barber.salonId,
                            preselectBarberId: barber.bookable ? barber.barberId : undefined })}>
                          <View style={styles.person}>
                            {barber.photo
                              ? <Image source={{ uri: barber.photo }} style={styles.avatar} />
                              : <View style={[styles.avatar, styles.avatarEmpty]}><Ionicons name="person" size={18} color={Colors.textMuted} /></View>}
                            <View style={styles.flex}>
                              <Text style={styles.name} numberOfLines={1}>{barber.name}</Text>
                              <Text style={styles.small} numberOfLines={1}>{barber.salonName}</Text>
                            </View>
                          </View>
                          <Text style={[styles.status, barber.bookable ? styles.statusOn : styles.statusOff]} numberOfLines={2}>
                            {barber.label}
                          </Text>
                          <Text style={styles.small} numberOfLines={1}>
                            {barber.rating}{barber.match ? ` · ${barber.match}` : ''}
                          </Text>
                          {!!barber.why && <Text style={styles.why} numberOfLines={3}>{barber.why}</Text>}
                        </Pressable>
                        {barber.canRemind && (
                          <Pressable accessibilityRole="button" disabled={!!remindingId}
                            onPress={() => remind(barber)} style={styles.link} hitSlop={6}>
                            <Text style={styles.linkText}>{remindingId === barber.barberId ? 'Saving…' : 'Remind me when back'}</Text>
                          </Pressable>
                        )}
                      </View>
                    ))}
                  </ScrollView>
                </View>
              ))}

              {view.services.length > 0 && <Text style={styles.section}>Services</Text>}
              {view.services.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
                  {view.services.map(item => (
                    <Pressable key={item.key} style={styles.card} accessibilityRole="button"
                      accessibilityLabel={`${item.name} at ${item.salonName}. Open salon`}
                      onPress={() => onOpenSalon({ branchId: item.salonId, preselectServiceId: item.serviceId })}>
                      <Text style={styles.name} numberOfLines={2}>{item.name}</Text>
                      <Text style={styles.small} numberOfLines={1}>{item.salonName}</Text>
                      <Text style={styles.price}>
                        Rs. {Number(item.price).toLocaleString()}{item.duration ? ` · ${item.duration} min` : ''}
                      </Text>
                      {!!item.match && <Text style={styles.small}>{item.match}</Text>}
                      {!!item.why && <Text style={styles.why} numberOfLines={3}>{item.why}</Text>}
                    </Pressable>
                  ))}
                </ScrollView>
              )}

              {view.salons.length > 0 && <Text style={styles.section}>Salons</Text>}
              {view.salons.map(item => (
                <Pressable key={item.key} style={styles.salon} accessibilityRole="button"
                  onPress={() => onOpenSalon({ branchId: item.salonId })}>
                  <View style={styles.flex}>
                    <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
                    {!!item.place && <Text style={styles.small} numberOfLines={1}>{item.place}</Text>}
                    <Text style={styles.small}>{item.rating}{item.match ? ` · ${item.match}` : ''}</Text>
                    {!!item.why && <Text style={styles.why} numberOfLines={2}>{item.why}</Text>}
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
                </Pressable>
              ))}
            </>
          )}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: Colors.background },
  bar: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 20, paddingTop: 16, paddingBottom: 12,
    borderBottomWidth: 1, borderColor: Colors.border },
  barText: { flex: 1 },
  heading: { fontSize: 20, fontWeight: '800', color: Colors.text },
  body: { paddingVertical: 16, paddingBottom: 40 },
  state: { margin: 24, textAlign: 'center' },
  section: { fontSize: 16, fontWeight: '800', color: Colors.text, marginHorizontal: 20, marginTop: 8, marginBottom: 6 },
  group: { fontSize: 12, fontWeight: '700', color: Colors.textGold, marginHorizontal: 20, marginBottom: 8, textTransform: 'uppercase' },
  row: { gap: 12, paddingHorizontal: 20, paddingBottom: 14 },
  card: { width: 210, padding: 14, borderRadius: 16, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border },
  cardMuted: { opacity: 0.75 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  avatar: { width: 38, height: 38, borderRadius: 19 },
  avatarEmpty: { backgroundColor: Colors.surfaceSecondary, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
  name: { fontSize: 15, fontWeight: '700', color: Colors.text },
  small: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  muted: { fontSize: 13, color: Colors.textSecondary, marginTop: 2 },
  status: { fontSize: 12, fontWeight: '700', marginBottom: 2 },
  statusOn: { color: Colors.success },
  statusOff: { color: '#9A6516' },
  price: { fontSize: 14, fontWeight: '700', color: Colors.text, marginTop: 6 },
  why: { fontSize: 12, color: Colors.text, marginTop: 8, lineHeight: 17 },
  link: { marginTop: 10, minHeight: 32, justifyContent: 'center' },
  linkText: { color: Colors.secondary, fontWeight: '700', fontSize: 13 },
  salon: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 20, marginBottom: 10, padding: 14,
    borderRadius: 16, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border },
});
