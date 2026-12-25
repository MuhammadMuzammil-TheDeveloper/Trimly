import React, { useCallback, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import Colors from '../../../constants/Colors';
import { Button, State, ui, useResource } from '../../../components/shared/Panel';
import useSalonForm from '../../../hooks/useSalonForm';
import SalonPicker from '../SalonPicker';
import ownerService from '../../../services/ownerService';
import { staffDate } from '../../../services/ownerStaffService';
import useAuthStore from '../../../store/useAuthStore';
import useOwnerSalonStore, { activeSalonId } from '../../../store/useOwnerSalonStore';
import { accountOf, idOf } from '../../../utils/bookingUtils';

const DAY = {
  MONDAY: 'Monday', TUESDAY: 'Tuesday', WEDNESDAY: 'Wednesday', THURSDAY: 'Thursday',
  FRIDAY: 'Friday', SATURDAY: 'Saturday', SUNDAY: 'Sunday',
};

// What a requested day says: hours and break, or a day off.
const dayText = (day) => (day.isWorkingDay
  ? `${day.startTime} – ${day.endTime}${day.breakStart && day.breakEnd ? ` · break ${day.breakStart} – ${day.breakEnd}` : ''}`
  : 'Day off');

// Salon and account a decision was started for must still be current when it returns.
const scopeNow = () => ({
  branchId: activeSalonId(useOwnerSalonStore.getState()),
  account: accountOf(useAuthStore.getState()),
});
const sameScope = (a, b) => !!a.branchId && a.branchId === b.branchId && a.account === b.account;

export default function OwnerScheduleRequestsScreen({ navigation }) {
  const token = useAuthStore(state => state.token);
  const account = useAuthStore(state => accountOf(state));
  const { salons, selectedId } = useOwnerSalonStore();
  const branchId = activeSalonId({ salons, selectedId });
  const salonName = salons.find(salon => idOf(salon) === branchId)?.name;

  const load = useCallback(
    () => (branchId && token ? ownerService.getScheduleRequests(token, branchId) : Promise.resolve(null)),
    [branchId, token, account],
  );
  const result = useResource(load);
  const data = result.data?.branchId === branchId ? result.data : null;

  // Choices per request and day: 'APPROVE' or 'REJECT'. Nothing is chosen for the owner.
  const [choices, setChoices] = useState({});
  const [sending, setSending] = useState('');
  const [notice, setNotice] = useState('');
  const lock = useRef(false);
  useSalonForm({ open: Object.keys(choices).length > 0, dirty: true, busy: !!sending, close: () => setChoices({}) });

  const choose = (requestId, dayOfWeek, value) =>
    setChoices(prev => ({ ...prev, [requestId]: { ...prev[requestId], [dayOfWeek]: value } }));
  const chooseAll = (request, value) =>
    setChoices(prev => ({ ...prev, [request.requestId]: Object.fromEntries(request.days.map(day => [day.dayOfWeek, value])) }));

  const submit = (request) => {
    const picked = choices[request.requestId] || {};
    if (lock.current || request.days.some(day => !picked[day.dayOfWeek])) return;
    const approvedDays = request.days.filter(day => picked[day.dayOfWeek] === 'APPROVE').map(day => day.dayOfWeek);
    const rejectedDays = request.days.filter(day => picked[day.dayOfWeek] === 'REJECT').map(day => day.dayOfWeek);
    Alert.alert('Save your decision?',
      `${request.barberName}: ${approvedDays.length} approved, ${rejectedDays.length} rejected. ` +
      `Approved days start on ${staffDate(request.effectiveDate)}. This cannot be undone.`, [
        { text: 'Back', style: 'cancel' },
        { text: 'Save', onPress: async () => {
          if (lock.current) return;
          const scope = scopeNow();
          if (!sameScope(scope, { branchId, account })) { setNotice('The salon changed. Please check the list again.'); return; }
          lock.current = true;
          setSending(request.requestId);
          setNotice('');
          try {
            await ownerService.reviewScheduleRequest(token, scope.branchId, request.requestId, { approvedDays, rejectedDays });
            if (sameScope(scope, scopeNow())) setNotice(`${request.barberName}'s request is saved.`);
          } catch (error) {
            if (!sameScope(scope, scopeNow())) return;
            const status = error?.response?.status;
            const server = error?.response?.data?.error?.message || error?.response?.data?.message;
            setNotice(!error?.response || status >= 500
              ? 'We could not confirm the decision. The list has been refreshed; check it before trying again.'
              : server || error.message || 'Could not save the decision.');
          } finally {
            lock.current = false;
            setSending('');
            setChoices(prev => { const { [request.requestId]: _gone, ...rest } = prev; return rest; });
            if (sameScope(scope, scopeNow())) result.reload();
          }
        } },
      ]);
  };

  return (
    <SafeAreaView style={ui.fill} edges={['top']}>
      <View style={ui.bar}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={10} onPress={() => navigation.goBack()}>
          <Ionicons name="chevron-back" size={24} color={Colors.textLight} />
        </Pressable>
        <Text style={[ui.heading, styles.title]} numberOfLines={1}>Schedule requests</Text>
        <View style={styles.side} />
      </View>

      <ScrollView contentContainerStyle={ui.body}>
        <SalonPicker disabled={!!sending} />
        {!!branchId && salons.length > 1 && <Text style={ui.muted}>Showing {salonName}</Text>}
        {!!branchId && (
          <>
            <Text style={ui.muted}>
              Barbers ask to change their working hours. Approve or reject each day. Approved days start 7 days after the request.
            </Text>
            {!!notice && (
              <Pressable accessibilityRole="button" onPress={() => setNotice('')} style={[ui.card, styles.notice]}>
                <Text style={ui.text}>{notice}</Text>
                <Text style={ui.gold}>Dismiss</Text>
              </Pressable>
            )}
            <State result={result}>
              {(data?.requests || []).length === 0 ? (
                <View style={ui.card}>
                  <Text style={ui.label}>No requests waiting</Text>
                  <Text style={ui.muted}>When a barber asks to change their schedule, it appears here.</Text>
                  <Button title="Refresh" onPress={result.reload} />
                </View>
              ) : data.requests.map(request => {
                const picked = choices[request.requestId] || {};
                const done = request.days.every(day => picked[day.dayOfWeek]);
                const busy = sending === request.requestId;
                return (
                  <View key={request.requestId} style={ui.card}>
                    <Text style={ui.label}>{request.barberName}</Text>
                    <Text style={ui.muted}>Starts {staffDate(request.effectiveDate)} if approved</Text>

                    {request.days.map(day => (
                      <View key={day.dayOfWeek} style={styles.dayRow}>
                        <View style={styles.dayText}>
                          <Text style={ui.text}>{DAY[day.dayOfWeek]}</Text>
                          <Text style={ui.muted}>{dayText(day)}</Text>
                        </View>
                        {[['APPROVE', 'Approve'], ['REJECT', 'Reject']].map(([value, label]) => {
                          const on = picked[day.dayOfWeek] === value;
                          return (
                            <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: on, disabled: busy }}
                              accessibilityLabel={`${label} ${DAY[day.dayOfWeek]}`} disabled={busy}
                              onPress={() => choose(request.requestId, day.dayOfWeek, value)}
                              style={[styles.choice, on && (value === 'APPROVE' ? styles.approveOn : styles.rejectOn)]}>
                              <Text style={on ? styles.choiceOnText : ui.muted}>{label}</Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    ))}

                    <View style={styles.bulk}>
                      <Pressable accessibilityRole="button" disabled={busy} onPress={() => chooseAll(request, 'APPROVE')}>
                        <Text style={ui.gold}>Approve all</Text>
                      </Pressable>
                      <Pressable accessibilityRole="button" disabled={busy} onPress={() => chooseAll(request, 'REJECT')}>
                        <Text style={ui.gold}>Reject all</Text>
                      </Pressable>
                    </View>
                    <Button title={busy ? 'Saving…' : done ? 'Save decision' : 'Choose a decision for every day'}
                      onPress={() => submit(request)} disabled={busy || !done} />
                  </View>
                );
              })}
            </State>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  title: { flex: 1, textAlign: 'center', marginHorizontal: 12 },
  side: { width: 24 },
  notice: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  dayRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  dayText: { flex: 1 },
  choice: {
    paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: Colors.surfaceDarkSecondary,
  },
  approveOn: { backgroundColor: Colors.success, borderColor: Colors.success },
  rejectOn: { backgroundColor: Colors.error, borderColor: Colors.error },
  choiceOnText: { color: Colors.white, fontWeight: '700', fontSize: 13 },
  bulk: { flexDirection: 'row', justifyContent: 'space-between', marginVertical: 8 },
});
