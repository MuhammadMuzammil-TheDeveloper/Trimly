import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Colors from '../../../constants/Colors';
import staff, { staffDate } from '../../../services/ownerStaffService';
import { useStaffRead, useStaffScope } from './useOwnerStaff';
import SubstituteModal from './SubstituteModal';

const filters = [
  ['ALL', 'All'],
  ['CONFIRMED', 'Confirmed'],
  ['PENDING_BARBER_APPROVAL', 'Awaiting barber'],
];

const OwnerBarberBookingsScreen = ({ navigation, route }) => {
  const { barberProfileId, barberName, barberUserId, scope: expected, focus } = route.params || {};
  const scope = useStaffScope(expected || {});
  const [status, setStatus] = useState('ALL');
  const [selected, setSelected] = useState(null);
  const load = useCallback(async () => {
    const rows = await staff.upcoming(scope, barberProfileId);
    if (barberProfileId && (!barberUserId || rows.some(b => b.barberId !== barberUserId))) {
      throw new Error('Barber assignment changed. Reopen this barber from Staff.');
    }
    return rows;
  }, [scope, barberProfileId, barberUserId]);
  const { data, loading, error, reload } = useStaffRead(scope, load);
  const [gone, setGone] = useState(false);
  const opens = useRef(0);
  const open = row => setSelected({ row, scope, key: ++opens.current });
  const close = useCallback(() => setSelected(null), []);
  const bookings = (data || []).filter(row => status === 'ALL' || row.status === status);
  // A booking chosen in one salon, or left behind, is never shown again by itself.
  useEffect(() => navigation.addListener?.('blur', close), [navigation, close]);
  useEffect(() => () => { setSelected(null); setGone(false); }, [scope?.ownerId, scope?.branchId]);

  // Opened from a substitute notice. Every navigation has its own params object, so each one
  // opens its booking once, judged on a list read after the request.
  const request = focus && !barberProfileId ? route.params : null;
  const focusRun = useRef(null);
  useEffect(() => {
    let run = focusRun.current;
    if (!run || run.request !== request) {
      run = { request, seen: run ? data : undefined, done: !request };
      focusRun.current = run;
      setSelected(null);
      setGone(false);
      if (request && run.seen) reload();
    }
    if (run.done || !Array.isArray(data) || data === run.seen) return;
    run.done = true;
    const row = data.find(item => item.bookingId === focus);
    if (row) open(row);
    else setGone(true);
  }, [request, data]);
  const shown = selected && scope && selected.scope?.ownerId === scope.ownerId &&
    selected.scope.branchId === scope.branchId ? selected : null;

  const renderBooking = ({ item }) => (
    <View style={styles.bookingCard}>
      <View style={styles.bookingTop}>
        <View style={styles.customerIcon}>
          <Ionicons name="person-outline" size={19} color={Colors.secondary} />
        </View>
        <View style={styles.customerInfo}>
          <Text style={styles.customerName}>{item.customerName || 'Customer'}</Text>
          <Text style={styles.bookingCode}>Ref {item.bookingId.slice(-8)}</Text>
        </View>
        <Text style={styles.statusText}>{filters.find(([id]) => id === item.status)?.[1]}</Text>
      </View>
      <View style={styles.cardDivider} />
      <Text style={styles.sectionTitle}>{staffDate(item.bookingDate)} · {item.startTime} – {item.endTime}</Text>
      <Text style={styles.detailRowText}>{item.barberName || 'Unassigned'}{item.services ? ' · ' + item.services : ''}</Text>
      {!!item.issue && <Text style={styles.detailRowText}>{item.issue}</Text>}
      {!!item.autoCancelAt && <Text style={styles.errorText}>
        Auto-cancellation on {staffDate(item.autoCancelAt, true)} (Karachi)
      </Text>}
      <View style={styles.cardFooter}>
        <View>
          <Text style={styles.amountLabel}>Deposit</Text>
          <Text style={styles.amount}>{Number.isFinite(item.depositAmount) ? 'Rs ' + item.depositAmount : 'Unavailable'}</Text>
        </View>
        <Pressable style={styles.retryButton} onPress={() => open(item)}>
          <Text style={styles.retryText}>Manage booking</Text>
        </Pressable>
      </View>
    </View>
  );

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Pressable accessibilityLabel="Back" style={styles.backButton} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={21} color={Colors.text} />
        </Pressable>
        <View style={styles.headerInfo}>
          <Text style={styles.heading}>{barberProfileId ? 'Upcoming paid bookings' : 'Needs a substitute'}</Text>
          <Text style={styles.subheading}>
            {scope ? (barberName || 'Choose a replacement or cancel a visit') : 'Return to Staff'}
          </Text>
        </View>
      </View>
      <FlatList data={bookings} keyExtractor={item => item.bookingId} renderItem={renderBooking}
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={!!loading} onRefresh={reload} tintColor={Colors.secondary} />}
        ListHeaderComponent={
          <View style={styles.filterSection}>
            {gone && <Text style={styles.stateText}>This booking is no longer listed as needing a substitute.</Text>}
            <View style={styles.filterList}>
              {filters.map(([id, label]) => (
                <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: status === id }}
                  onPress={() => setStatus(id)} style={[styles.filterChip, status === id && styles.activeFilterChip]}>
                  <Text style={[styles.filterText, status === id && styles.activeFilterText]}>{label}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.centerState}>
            {loading ? <ActivityIndicator color={Colors.secondary} /> : error ? <>
              <Text style={styles.errorText}>{error}</Text>
              {!!scope && <Pressable style={styles.retryButton} onPress={reload}>
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>}
            </> : <>
              <Text style={styles.emptyTitle}>{status !== 'ALL' ? 'No matching bookings' :
                barberProfileId ? 'No upcoming paid bookings' : 'No bookings need a substitute'}</Text>
              {barberProfileId && !data?.length && <Text style={styles.stateText}>
                Return to the barber’s profile to remove them if needed.
              </Text>}
            </>}
          </View>
        } />
      {!!shown && <SubstituteModal key={shown.key} scope={scope} booking={shown.row}
        close={close} refresh={() => { close(); reload(); }} />}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 17,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  headerInfo: {
    flex: 1,
  },
  heading: {
    fontSize: 21,
    fontWeight: '700',
    color: Colors.text,
  },
  subheading: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 3,
  },
  listContent: {
    padding: 20,
    paddingBottom: 35,
    flexGrow: 1,
  },
  filterSection: {
    marginBottom: 18,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 11,
  },
  filterList: {
    flexDirection: "row", flexWrap: "wrap",
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },
  activeFilterChip: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  filterText: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  activeFilterText: {
    color: Colors.white,
  },
  bookingCard: {
    backgroundColor: Colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 15,
    marginBottom: 12,
  },
  bookingTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  customerIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  customerInfo: {
    flex: 1,
  },
  customerName: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.text,
  },
  bookingCode: {
    fontSize: 11,
    color: Colors.textMuted,
    marginTop: 3,
  },
  statusText: {
    fontSize: 10,
    fontWeight: '700',
  },
  cardDivider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: 13,
  },
  detailRowText: { color: Colors.textSecondary, marginBottom: 12 },
  cardFooter: {
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    marginTop: 5,
    paddingTop: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  amountLabel: {
    fontSize: 11,
    color: Colors.textSecondary,
  },
  amount: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.text,
  },
  centerState: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 45,
    paddingHorizontal: 20,
  },
  stateText: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 9,
    textAlign: 'center',
  },
  errorText: {
    fontSize: 12,
    color: Colors.error,
    marginTop: 10,
    textAlign: 'center',
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.text,
    marginTop: 12,
  },
  retryButton: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 9,
  },
  retryText: {
    color: Colors.white,
    fontSize: 12,
    fontWeight: '600',
  },
});

export default OwnerBarberBookingsScreen;
