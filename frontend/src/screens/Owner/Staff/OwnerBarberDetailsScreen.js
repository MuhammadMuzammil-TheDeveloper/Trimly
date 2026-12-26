
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  TextInput,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  Switch,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import Colors from '../../../constants/Colors';
import useSalonForm from '../../../hooks/useSalonForm';
import { useStaffRead, useStaffScope, useStaffWrite } from './useOwnerStaff';
import ownerStaffService from '../../../services/ownerStaffService';
import { karachiDate } from '../../../utils/bookingUtils';

const formatDay = (day) => {
  if (!day) return 'Day';
  return day.charAt(0) + day.slice(1).toLowerCase();
};

const formatDate = (date) => {
  if (!date) return '—';

  const parsed = new Date(date);

  if (Number.isNaN(parsed.getTime())) return '—';

  return parsed.toLocaleDateString('en', {
    day: 'numeric',
    month: 'short',
    year: 'numeric', timeZone: 'Asia/Karachi',
  });
};

const OwnerBarberDetailsScreen = () => {
  const navigation = useNavigation();
  const route = useRoute();

  const { barberProfileId, scope: expected } = route.params || {};
  const scope = useStaffScope(expected || {});
  const load = useCallback(() => ownerStaffService.getBarberDetails(scope, barberProfileId), [scope, barberProfileId]);
  const { data: barber, loading, error, reload } = useStaffRead(scope, load);
  const [removing, setRemoving] = useState(false);
  const [reason, setReason] = useState('');
  const removal = useStaffWrite(scope);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaveFrom, setLeaveFrom] = useState('');
  const [leaveTo, setLeaveTo] = useState('');
  const [leaveReason, setLeaveReason] = useState('');
  const toggle = useStaffWrite(scope);
  const away = useStaffWrite(scope);
  const back = useStaffWrite(scope);
  useSalonForm({
    open: removing || leaveOpen,
    dirty: (removing && !!reason) || (leaveOpen && !!(leaveFrom || leaveTo || leaveReason)),
    busy: removal.busy || toggle.busy || away.busy || back.busy,
    close: () => { setRemoving(false); setReason(''); setLeaveOpen(false); setLeaveFrom(''); setLeaveTo(''); setLeaveReason(''); },
  });
  const { name = 'Barber', phone, email, stats = {}, schedule = [], branch, employmentHistory: history = [] } = barber || {};
  const openBookings = () => navigation.navigate('OwnerBarberBookings', {
    scope, barberProfileId, barberName: name, barberUserId: barber.userId,
  });
  const setAvailable = value => toggle.prepare(
    () => ownerStaffService.setAvailability(scope, barberProfileId, value),
    () => reload(),
  )();
  // prepare() binds to the screen as it is when the button is pressed, so it is called then.
  const saveLeave = () => away.prepare(
    () => ownerStaffService.setUnavailability(scope, barberProfileId,
      { from: leaveFrom, to: leaveTo, reason: leaveReason }),
    result => {
      setLeaveOpen(false);
      setLeaveFrom('');
      setLeaveTo('');
      setLeaveReason('');
      reload();
      const count = result.affectedBookingsCount;
      Alert.alert('Leave saved', count > 0
        ? count + (count === 1 ? ' booking falls' : ' bookings fall') + ' in this period. Open Upcoming paid bookings to reassign ' +
          (count === 1 ? 'it.' : 'them.')
        : 'No bookings fall in this period.');
    }
  )();
  const endLeave = () => Alert.alert('Mark ' + name + ' available again?', 'The leave is removed from today.', [
    { text: 'Keep leave', style: 'cancel' },
    { text: 'Mark available', onPress: back.prepare(() => ownerStaffService.clearUnavailability(scope, barberProfileId), () => reload()) },
  ]);
  const remove = () => {
    const send = removal.prepare(
      () => ownerStaffService.removeBarber(scope, barberProfileId, reason),
      () => { navigation.goBack(); Alert.alert('Barber removed', name + ' has left this salon.'); },
      count => {
        setRemoving(false);
        Alert.alert('Upcoming bookings', name + ' has ' + (count || 'some') +
          ' upcoming paid bookings. Reassign or cancel each one before removing this barber.',
        [{ text: 'Close' }, { text: 'View bookings', onPress: openBookings }]);
      }
    );
    Alert.alert('Remove ' + name + '?', 'This ends their employment at ' + branch.name + '.', [
      { text: 'Keep barber', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: send },
    ]);
  };

  const renderSectionTitle = (title, action, onPress) => (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {action ? (
        <Pressable onPress={onPress}>
          <Text style={styles.sectionAction}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );

  // Leave that is running or still to come; an old record is not shown.
  const awayNow = !!barber?.unavailableFrom && !!barber?.unavailableTo &&
    String(barber.unavailableTo).slice(0, 10) >= karachiDate();

  const renderProfile = () => (
    <>
      <View style={styles.profileCard}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>
            {name.charAt(0).toUpperCase()}
          </Text>
        </View>

        <Text style={styles.name}>{name}</Text>

        <Text style={styles.contact}>
          {phone || email || 'Contact information unavailable'}
        </Text>

        <View style={styles.statusBadge}>
          <View
            style={[
              styles.statusDot,
              {
                backgroundColor: barber?.isAvailable
                  ? Colors.success
                  : Colors.textMuted,
              },
            ]}
          />
          <Text style={styles.statusText}>
            {barber?.isAvailable ? 'Available' : 'Unavailable'}
          </Text>
        </View>
      </View>

      {renderSectionTitle('Performance', 'View statistics', () =>
        navigation.navigate('OwnerBarberStatistics', {
          barberProfileId,
          branchId: scope.branchId,
          barberName: name,
        })
      )}

      <View style={styles.statsCard}>
        <View style={styles.statItem}>
          <Text style={styles.statValue}>
            {stats.completedBookings ?? barber?.completedBookings ?? 0}
          </Text>
          <Text style={styles.statLabel}>Completed</Text>
        </View>

        <View style={styles.statDivider} />

        <View style={styles.statItem}>
          <Text style={styles.statValue}>
            {Number(barber?.avgRating || 0).toFixed(1)}
          </Text>
          <Text style={styles.statLabel}>Rating</Text>
        </View>

        <View style={styles.statDivider} />

        <View style={styles.statItem}>
          <Text style={styles.statValue}>
            {barber?.ratingCount || 0}
          </Text>
          <Text style={styles.statLabel}>Reviews</Text>
        </View>
      </View>

      {renderSectionTitle(
        'Contact Information'
      )}

      <View style={styles.infoCard}>
        <InfoRow icon="call-outline" label="Phone" value={phone} />
        <InfoRow icon="mail-outline" label="Email" value={email} />
      </View>

      {renderSectionTitle('Availability')}

      <View style={styles.infoCard}>
        <View style={styles.switchRow}>
          <View style={styles.switchText}>
            <Text style={styles.switchTitle}>{barber?.isAvailable ? 'Available for bookings' : 'Not taking bookings'}</Text>
            <Text style={styles.emptyText}>Customers cannot book while this is off. Existing bookings stay.</Text>
          </View>
          <Switch value={!!barber?.isAvailable} onValueChange={setAvailable}
            disabled={!barber || toggle.busy || toggle.uncertain} accessibilityLabel="Available for bookings" />
        </View>
        {!!toggle.error && <Text style={styles.errorText}>{toggle.error}</Text>}
      </View>

      {renderSectionTitle('Work Schedule', 'View schedule', () =>
        navigation.navigate('OwnerBarberSchedule', {
          scope,
          barberProfileId,
          barberName: name,
        })
      )}

      <View style={styles.infoCard}>
        {schedule.length > 0 ? (
          schedule.map((item, index) => (
            <View key={item._id || item.dayOfWeek || index} style={styles.scheduleRow}>
              <Text style={styles.scheduleDay}>
                {formatDay(item.dayOfWeek)}
              </Text>

              <Text style={styles.scheduleTime}>
                {item.isWorkingDay
                  ? `${item.startTime || '—'} – ${item.endTime || '—'}`
                  : 'Day off'}
              </Text>
            </View>
          ))
        ) : (
          <Text style={styles.emptyText}>
            No schedule information available.
          </Text>
        )}
      </View>

      {renderSectionTitle('Salon leave', leaveOpen || awayNow ? null : 'Set leave', () => setLeaveOpen(true))}

      <View style={styles.infoCard}>
        {awayNow ? (
          <>
            <InfoRow icon="calendar-outline" label="Away" value={formatDate(barber.unavailableFrom) + ' – ' + formatDate(barber.unavailableTo)} />
            <InfoRow icon="chatbubble-outline" label="Reason" value={barber.unavailabilityReason} />
            {!!back.error && <Text style={styles.errorText}>{back.error}</Text>}
            <Pressable style={styles.removeAction} disabled={back.busy || back.uncertain} onPress={endLeave}>
              <Text style={styles.sectionAction}>{back.busy ? 'Saving…' : 'Mark available again'}</Text>
            </Pressable>
          </>
        ) : leaveOpen ? (
          <View style={{ gap: 10, paddingVertical: 12 }}>
            <TextInput style={styles.reason} value={leaveFrom} onChangeText={text => { setLeaveFrom(text); away.clearError(); }}
              editable={!away.busy && !away.uncertain} maxLength={10} placeholder="First day (YYYY-MM-DD)" accessibilityLabel="First day" />
            <TextInput style={styles.reason} value={leaveTo} onChangeText={text => { setLeaveTo(text); away.clearError(); }}
              editable={!away.busy && !away.uncertain} maxLength={10} placeholder="Last day (YYYY-MM-DD)" accessibilityLabel="Last day" />
            <TextInput style={styles.reason} value={leaveReason} onChangeText={text => { setLeaveReason(text); away.clearError(); }}
              editable={!away.busy && !away.uncertain} maxLength={300} multiline placeholder="Reason" accessibilityLabel="Reason for leave" />
            {!!away.error && <Text style={styles.errorText}>{away.error}</Text>}
            {!away.uncertain && <Pressable style={[styles.removeAction, away.busy && { opacity: 0.5 }]} disabled={away.busy} onPress={saveLeave}>
              <Text style={styles.sectionAction}>{away.busy ? 'Saving…' : 'Save leave'}</Text>
            </Pressable>}
            <Pressable style={styles.removeAction} disabled={away.busy}
              onPress={() => { if (away.uncertain) navigation.goBack(); else { setLeaveOpen(false); away.clearError(); } }}>
              <Text style={styles.sectionTitle}>{away.uncertain ? 'Return to Staff' : 'Cancel'}</Text>
            </Pressable>
          </View>
        ) : (
          <Text style={styles.emptyText}>No leave set.</Text>
        )}
      </View>
      <Text style={styles.leaveNote}>Set by the salon. The barber adds their own time off separately.</Text>

      {renderSectionTitle('Salon Branch')}

      <View style={styles.infoCard}>
        <InfoRow
          icon="business-outline"
          label="Branch"
          value={
            typeof branch === 'string'
              ? branch
              : branch?.name || branch?.branchName
          }
        />
        <InfoRow
          icon="location-outline"
          label="Address"
          value={branch?.address}
        />
      </View>

      {renderSectionTitle('Employment History')}

      <View style={styles.infoCard}>
        {history.length > 0 ? (
          history.map((item, index) => (
            <View key={item._id || index} style={styles.historyItem}>
              <View style={styles.historyIcon}>
                <Ionicons
                  name="briefcase-outline"
                  size={17}
                  color={Colors.secondary}
                />
              </View>

              <View style={styles.historyContent}>
                <Text style={styles.historyTitle}>
                  {item.branchId?.name || item.branchName || item.branch?.name || 'Salon Branch'}
                </Text>
                <Text style={styles.historyDate}>
                  {formatDate(item.joinedAt || item.startDate)}
                  {' – '}
                  {item.leftAt || item.endDate
                    ? formatDate(item.leftAt || item.endDate)
                    : 'Present'}
                </Text>
              </View>
            </View>
          ))
        ) : (
          <Text style={styles.emptyText}>
            No employment history available.
          </Text>
        )}
      </View>

      <Pressable
        style={styles.bookingsButton}
        onPress={openBookings}
      >
        <Ionicons name="calendar-outline" size={19} color={Colors.white} />
        <Text style={styles.bookingsButtonText}>Upcoming paid bookings</Text>
        <Ionicons name="chevron-forward" size={18} color={Colors.white} />
      </Pressable>
      <View style={styles.removal}>
        {removing ? <>
          <Text style={styles.sectionTitle}>Remove from {branch.name}</Text>
          <TextInput style={styles.reason} value={reason} editable={!removal.busy && !removal.uncertain}
            placeholder="Reason for removal" accessibilityLabel="Reason for removal" maxLength={500} multiline
            onChangeText={text => { setReason(text); removal.clearError(); }} />
          {!!removal.error && <Text style={styles.errorText}>{removal.error}</Text>}
          {!removal.uncertain && <Pressable disabled={removal.busy || reason.trim().length < 3}
            style={[styles.removeAction, (removal.busy || reason.trim().length < 3) && { opacity: 0.5 }]} onPress={remove}>
            <Text style={styles.danger}>{removal.busy ? 'Removing…' : 'Confirm removal'}</Text>
          </Pressable>}
          <Pressable disabled={removal.busy} style={styles.removeAction}
            onPress={() => { if (removal.uncertain) navigation.goBack(); else { setRemoving(false); removal.clearError(); } }}>
            <Text style={styles.sectionTitle}>{removal.uncertain ? 'Return to Staff' : 'Keep barber'}</Text>
          </Pressable>
        </> : <Pressable style={styles.removeAction} onPress={() => setRemoving(true)}>
          <Text style={styles.danger}>Remove barber</Text>
        </Pressable>}
      </View>
    </>
  );

  if (loading) {
    return (
      <View style={styles.centerState}>
        <ActivityIndicator size="large" color={Colors.secondary} />
        <Text style={styles.stateText}>Loading barber details...</Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={false}
          enabled={!removal.busy}
          onRefresh={() => { if (!removal.busy) reload(); }}
          tintColor={Colors.secondary}
        />
      }
    >
      <View style={styles.topBar}>
        <Pressable
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <Ionicons name="arrow-back" size={21} color={Colors.text} />
        </Pressable>

        <Text style={styles.topBarTitle}>Barber Details</Text>

        <View style={styles.backButton} />
      </View>

      {error ? (
        <View style={styles.errorCard}>
          <Ionicons
            name="alert-circle-outline"
            size={20}
            color={Colors.error}
          />
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={scope ? reload : () => navigation.goBack()}>
            <Text style={styles.retryText}>{scope ? 'Retry' : 'Go back'}</Text>
          </Pressable>
        </View>
      ) : null}

      {barber && renderProfile()}
    </ScrollView>
  );
};

const InfoRow = ({ icon, label, value }) => (
  <View style={styles.infoRow}>
    <Ionicons name={icon} size={18} color={Colors.textSecondary} />
    <View style={styles.infoContent}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value || 'Not available'}</Text>
    </View>
  </View>
);

const styles = StyleSheet.create({
  removal: { marginTop: 20, gap: 8 },
  danger: { color: Colors.error, fontWeight: '700' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  switchText: { flex: 1 },
  switchTitle: { fontSize: 15, fontWeight: '700', color: Colors.text, marginBottom: 2 },
  leaveNote: { fontSize: 12, color: Colors.textSecondary, marginTop: -15, marginBottom: 22 },
  removeAction: { minHeight: 46, alignItems: 'center', justifyContent: 'center' },
  reason: { padding: 12, borderRadius: 10, backgroundColor: Colors.surface, minHeight: 56, color: Colors.text },
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    padding: 20,
    paddingBottom: 35,
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.background,
  },
  stateText: {
    color: Colors.textSecondary,
    marginTop: 12,
    fontSize: 13,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 22,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBarTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Colors.text,
  },
  profileCard: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 22,
    alignItems: 'center',
  },
  avatar: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  avatarText: {
    fontSize: 29,
    fontWeight: '700',
    color: Colors.primary,
  },
  name: {
    fontSize: 21,
    fontWeight: '700',
    color: Colors.text,
  },
  contact: {
    fontSize: 13,
    color: Colors.textSecondary,
    marginTop: 5,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.background,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    marginTop: 13,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  statsCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 14,
    paddingVertical: 17,
    marginTop: 14,
    marginBottom: 25,
  },
  statItem: {
    flex: 1,
    alignItems: 'center',
  },
  statValue: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.text,
  },
  statLabel: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 4,
  },
  statDivider: {
    width: 1,
    height: 34,
    backgroundColor: Colors.border,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 11,
    marginTop: 5,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.text,
  },
  sectionAction: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.secondary,
  },
  infoCard: {
    backgroundColor: Colors.surface,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 15,
    paddingVertical: 5,
    marginBottom: 23,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  infoContent: {
    flex: 1,
  },
  infoLabel: {
    fontSize: 11,
    color: Colors.textSecondary,
  },
  infoValue: {
    fontSize: 13,
    color: Colors.text,
    fontWeight: '600',
    marginTop: 3,
  },
  scheduleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  scheduleDay: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.text,
  },
  scheduleTime: {
    fontSize: 12,
    color: Colors.textSecondary,
  },
  emptyText: {
    fontSize: 12,
    color: Colors.textMuted,
    paddingVertical: 15,
  },
  historyItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  historyIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyContent: {
    flex: 1,
  },
  historyTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.text,
  },
  historyDate: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 4,
  },
  bookingsButton: {
    backgroundColor: Colors.primary,
    borderRadius: 11,
    paddingHorizontal: 16,
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  bookingsButtonText: {
    color: Colors.white,
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
    marginLeft: 10,
  },
  errorCard: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    padding: 13,
    marginBottom: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    color: Colors.error,
  },
  retryText: {
    fontSize: 12,
    color: Colors.secondary,
    fontWeight: '700',
  },
});

export default OwnerBarberDetailsScreen;
