import React, { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import Colors from '../../../constants/Colors';
import { Button, Field, Panel, State, ui, useAction, useResource } from '../../../components/shared/Panel';
import SalonPicker from '../SalonPicker';
import ownerService from '../../../services/ownerService';
import useAuthStore from '../../../store/useAuthStore';
import useOwnerSalonStore, { activeSalonId } from '../../../store/useOwnerSalonStore';
import { accountOf, idOf } from '../../../utils/bookingUtils';
import { supports } from '../../../utils/featureFlags';
import {
  STATUS_TEXT, barPercent, dayLabel, decisionFailure, hours, readDiscount,
} from '../../../utils/discountSuggestions';

const LIMITS = 'Applying sets this discount on the chosen services in Services. Booking totals do not use ' +
  'service discounts yet, so customers are not charged less. The discount stays on until you change it in Services.';

// Off until booking prices use service discounts. Suggestions, Ignore and removal in Services stay available.
const canApply = () => supports('discountApplication');
const PAUSED = 'Applying discounts is temporarily unavailable until booking prices support them. ' +
  'You can still review quiet days, ignore suggestions and remove existing discounts in Services.';

// The salon and account a decision was started for must still be current when it returns.
const scopeNow = () => ({
  branchId: activeSalonId(useOwnerSalonStore.getState()),
  account: accountOf(useAuthStore.getState()),
});
const sameScope = (a, b) => !!a.branchId && a.branchId === b.branchId && a.account === b.account;

async function allServices(token, branchId) {
  const rows = [];
  for (let page = 1; page <= 20; page++) {
    const data = await ownerService.getServices(token, branchId, page);
    rows.push(...data.services);
    if (page >= data.totalPages) break;
  }
  return rows.filter(row => row.isActive !== false);
}

export default function OwnerDiscountSuggestionsScreen({ navigation }) {
  const token = useAuthStore(state => state.token);
  const account = useAuthStore(state => accountOf(state));
  const { salons, selectedId } = useOwnerSalonStore();
  const branchId = activeSalonId({ salons, selectedId });
  const salonName = salons.find(salon => idOf(salon) === branchId)?.name;

  const load = useCallback(
    () => (branchId && token ? ownerService.getDiscountSuggestions(token, branchId) : Promise.resolve(null)),
    [branchId, token, account],
  );
  const result = useResource(load);
  const [saved, setSaved] = useState({ branchId: '', rows: {} });
  const [notice, setNotice] = useState('');
  const [applying, setApplying] = useState(null);
  const ignore = useAction();

  const data = result.data?.branchId === branchId ? result.data : null;
  const rows = (data?.suggestions || []).map(row =>
    (saved.branchId === branchId && saved.rows[row.suggestionId]) || row);

  const keep = (scope, row) => setSaved(previous => ({
    branchId: scope.branchId,
    rows: { ...(previous.branchId === scope.branchId ? previous.rows : {}), [row.suggestionId]: row },
  }));

  const afterFailure = (error) => {
    const failure = decisionFailure(error);
    setNotice(failure.text);
    if (failure.reload) { setSaved({ branchId: '', rows: {} }); result.reload(); }
  };

  const confirmIgnore = (row) => {
    Alert.alert('Ignore this suggestion?', `${dayLabel(row.date)} keeps its normal prices.`, [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Ignore',
        style: 'destructive',
        onPress: () => ignore.run(async () => {
          const scope = scopeNow();
          if (!sameScope(scope, { branchId, account })) { setNotice('The salon changed. Please check the list again.'); return; }
          setNotice('');
          try {
            const decision = await ownerService.ignoreDiscountSuggestion(token, scope.branchId, row.suggestionId);
            if (!sameScope(scope, scopeNow())) return;
            keep(scope, decision);
            setNotice(`${dayLabel(row.date)} ignored.`);
          } catch (error) {
            if (sameScope(scope, scopeNow())) afterFailure(error);
          }
        }),
      },
    ]);
  };

  return (
    <SafeAreaView style={ui.fill} edges={['top']}>
      <View style={ui.bar}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={10} onPress={() => navigation.goBack()}>
          <Ionicons name="chevron-back" size={24} color={Colors.textLight} />
        </Pressable>
        <Text style={[ui.heading, styles.title]} numberOfLines={1}>Quiet days ahead</Text>
        <View style={styles.side} />
      </View>

      <ScrollView contentContainerStyle={ui.body}>
        <SalonPicker disabled={ignore.busy || !!applying} />
        {!!branchId && salons.length > 1 && <Text style={ui.muted}>Showing {salonName}</Text>}

        {!!branchId && (
          <>
            <Text style={ui.muted}>
              Days in the next week where less than {data?.thresholdPercent ?? 35}% of the barbers' working time is
              booked. You decide whether to offer a discount.
            </Text>
            {!canApply() && (
              <View style={[ui.card, styles.warning]}><Text style={ui.text}>{PAUSED}</Text></View>
            )}
            {!!notice && (
              <Pressable accessibilityRole="button" onPress={() => setNotice('')} style={[ui.card, styles.notice]}>
                <Text style={ui.text}>{notice}</Text>
                <Text style={ui.gold}>Dismiss</Text>
              </Pressable>
            )}
            {!!ignore.error && <Text style={ui.error}>{ignore.error}</Text>}
            <State result={result}>
              {rows.length === 0 ? (
                <View style={ui.card}>
                  <Text style={ui.label}>No quiet days</Text>
                  <Text style={ui.muted}>Every working day in the next week is at least {data?.thresholdPercent ?? 35}% booked.</Text>
                  <Button title="Refresh" onPress={result.reload} />
                </View>
              ) : rows.map(row => (
                <SuggestionCard key={row.suggestionId} row={row} threshold={data.thresholdPercent}
                  busy={ignore.busy || !!applying} applyEnabled={canApply()}
                  onApply={() => { if (!canApply()) return; setNotice(''); setApplying({ row, branchId, account }); }}
                  onIgnore={() => confirmIgnore(row)} />
              ))}
            </State>
          </>
        )}
      </ScrollView>

      {applying && canApply() && (
        <ApplyDiscount
          suggestion={applying.row}
          scope={{ branchId: applying.branchId, account: applying.account }}
          token={token}
          onClose={() => setApplying(null)}
          onApplied={(scope, decision) => {
            setApplying(null);
            keep(scope, decision);
            setNotice(`Discount of ${decision.appliedServices?.[0]?.discountPercent ?? ''}% set on ` +
              `${decision.appliedServices?.length ?? 0} services. Booking totals do not use it yet.`);
          }}
          onFailed={error => { setApplying(null); afterFailure(error); }}
        />
      )}
    </SafeAreaView>
  );
}

export function SuggestionCard({ row, threshold, busy, applyEnabled, onApply, onIgnore }) {
  const pending = row.status === 'PENDING';
  return (
    <View style={[ui.card, !pending && styles.decided]}>
      <View style={styles.cardTop}>
        <Text style={ui.label}>{dayLabel(row.date)}</Text>
        <Text style={[styles.status, pending && styles.statusPending]}>{STATUS_TEXT[row.status]}</Text>
      </View>
      <View style={styles.track} accessibilityLabel={`${row.occupancyPercent}% booked. Threshold ${threshold}%.`}>
        <View style={[styles.fill, { width: `${barPercent(row.occupancyPercent)}%` }]} />
        <View style={[styles.mark, { left: `${barPercent(threshold)}%` }]} />
      </View>
      <Text style={ui.muted}>
        {row.occupancyPercent}% booked{row.capacityMinutes ? ` · ${hours(row.bookedMinutes)} of ${hours(row.capacityMinutes)}` : ''} · line at {threshold}%
      </Text>
      <Text style={ui.text}>Suggested discount: <Text style={ui.gold}>{row.suggestedDiscountPercent}%</Text></Text>
      {!!row.reason && <Text style={ui.muted}>{row.reason}</Text>}
      {row.status === 'ACCEPTED' && row.appliedServices?.length > 0 && (
        <Text style={ui.muted}>
          {row.appliedServices[0].discountPercent}% set on {row.appliedServices.length} service{row.appliedServices.length === 1 ? '' : 's'}.
        </Text>
      )}
      {pending && (
        <View style={styles.actions}>
          <View style={styles.action}><Button title="Apply" onPress={onApply} disabled={busy || !applyEnabled} /></View>
          <View style={styles.action}><Button title="Ignore" onPress={onIgnore} disabled={busy} danger /></View>
        </View>
      )}
    </View>
  );
}

export function ApplyDiscount({ suggestion, scope, token, onClose, onApplied, onFailed }) {
  const load = useCallback(() => allServices(token, scope.branchId), [token, scope.branchId]);
  const services = useResource(load);
  const [chosen, setChosen] = useState(null);
  const [percent, setPercent] = useState(String(suggestion.suggestedDiscountPercent));
  const save = useAction();
  const ids = chosen ?? (services.data || []).map(row => row._id);
  const discount = readDiscount(percent);

  const toggle = id => setChosen(ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id]);

  const confirm = () => save.run(async () => {
    if (!canApply()) throw new Error(PAUSED);
    if (!sameScope(scope, scopeNow())) { onFailed({ response: { status: 409, data: { error: { message: 'The salon changed. Nothing was applied.' } } } }); return; }
    if (discount.error || !ids.length) throw new Error(discount.error || 'Choose at least one service.');
    try {
      const decision = await ownerService.acceptDiscountSuggestion(token, scope.branchId, suggestion.suggestionId,
        { serviceIds: ids, discountPercentage: discount.value });
      if (sameScope(scope, scopeNow())) onApplied(scope, decision);
    } catch (error) {
      if (!sameScope(scope, scopeNow())) return;
      // Validation problems stay in the panel; anything uncertain closes it and reloads.
      if (error?.response?.status === 400) throw error;
      onFailed(error);
    }
  });

  return (
    <Panel title={`Discount for ${dayLabel(suggestion.date)}`} onClose={onClose} busy={save.busy}>
      <Text style={ui.muted}>{suggestion.reason}</Text>
      <View style={[ui.card, styles.warning]}>
        <Text style={ui.text}>{canApply() ? LIMITS : PAUSED}</Text>
      </View>
      <Text style={ui.label}>Discount (1–70%)</Text>
      <Field value={percent} onChangeText={setPercent} keyboardType="number-pad" maxLength={2}
        placeholder="Discount percentage" editable={!save.busy} />
      {!!discount.error && <Text style={ui.error}>{discount.error}</Text>}
      <Text style={ui.label}>Services</Text>
      <State result={services}>
        {(services.data || []).length === 0 ? (
          <Text style={ui.muted}>This salon has no active services.</Text>
        ) : services.data.map(row => {
          const on = ids.includes(row._id);
          return (
            <Pressable key={row._id} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: save.busy }}
              disabled={save.busy} onPress={() => toggle(row._id)} style={styles.serviceRow}>
              <Ionicons name={on ? 'checkbox' : 'square-outline'} size={22} color={on ? Colors.accent : Colors.textMuted} />
              <View style={styles.serviceText}>
                <Text style={ui.text} numberOfLines={2}>{row.name}</Text>
                <Text style={ui.muted}>
                  Rs. {row.price}{row.discountPercentage ? ` · now ${row.discountPercentage}% off` : ''}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </State>
      {!!save.error && <Text style={ui.error}>{save.error}</Text>}
      <Button
        title={save.busy ? 'Applying…' : `Apply ${discount.value ?? '–'}% to ${ids.length} service${ids.length === 1 ? '' : 's'}`}
        onPress={confirm}
        disabled={!canApply() || save.busy || !!discount.error || !ids.length || !services.data}
      />
    </Panel>
  );
}

const styles = StyleSheet.create({
  title: { flex: 1, textAlign: 'center', marginHorizontal: 12 },
  side: { width: 24 },
  notice: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  decided: { opacity: 0.72 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  status: { color: '#C3B8AB', fontSize: 12, fontWeight: '700', flexShrink: 1, textAlign: 'right' },
  statusPending: { color: Colors.accent },
  track: { height: 10, borderRadius: 5, backgroundColor: Colors.surfaceDarkSecondary, overflow: 'visible', marginVertical: 4 },
  fill: { height: 10, borderRadius: 5, backgroundColor: Colors.secondary },
  mark: { position: 'absolute', top: -3, width: 2, height: 16, marginLeft: -1, backgroundColor: Colors.textLight },
  actions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  action: { flex: 1 },
  warning: { borderWidth: 1, borderColor: Colors.warning },
  serviceRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 6 },
  serviceText: { flex: 1 },
});
