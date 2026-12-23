import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Colors from '../../constants/Colors';
import { BLOCK } from '../../utils/redemption';

const money = value => 'Rs. ' + Number(value || 0).toLocaleString();
const clock = ms => new Date(ms + 5 * 3600000).toISOString().slice(11, 16);

// P4-31: optional points on the booking review. Amounts shown come from the server quote.
export default function RedeemPoints({ redemption: r, onCheck, offPeak, disabled, unavailableReason }) {
  if (unavailableReason) {
    return (
      <View style={styles.card}>
        <Text style={styles.title}>Use points</Text>
        <Text style={styles.muted}>{unavailableReason}</Text>
      </View>
    );
  }

  const known = r.redeemable !== null;
  const max = Math.floor((r.redeemable || 0) / BLOCK) * BLOCK;
  const step = (delta, label) => {
    const off = disabled || r.checking || (delta < 0 ? r.points === 0 : r.points >= max);
    return (
      <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={6} disabled={off}
        onPress={() => r.change(delta)}
        style={({ pressed }) => [styles.step, (pressed || off) && styles.dim]}>
        <Ionicons name={delta < 0 ? 'remove' : 'add'} size={18} color={Colors.primary} />
      </Pressable>
    );
  };

  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <Text style={styles.title}>Use points</Text>
        {known && <Text style={styles.muted}>{r.redeemable.toLocaleString()} points available</Text>}
      </View>

      {r.summaryError ? (
        <>
          <Text style={styles.error}>{r.summaryError}</Text>
          <Pressable accessibilityRole="button" disabled={disabled} onPress={r.reload} hitSlop={6} style={styles.link}>
            <Text style={styles.linkText}>Try again</Text>
          </Pressable>
        </>
      ) : !known ? (
        <ActivityIndicator color={Colors.secondary} />
      ) : max === 0 ? (
        <Text style={styles.muted}>
          {r.balance >= BLOCK ? 'Points cannot be used right now.'
            : 'You need at least 100 points to get a discount. 100 points = Rs. 50.'}
        </Text>
      ) : (
        <>
          <Text style={styles.muted}>Spend in blocks of 100 (100 points = Rs. 50), up to 30% of this booking.</Text>
          <View style={styles.stepper}>
            {step(-1, 'Fewer points')}
            <Text style={styles.points} accessibilityLiveRegion="polite">{r.points} points</Text>
            {step(1, 'More points')}
          </View>

          {r.points > 0 && r.points <= max && !r.quote && (
            <Pressable accessibilityRole="button" disabled={disabled || r.checking} onPress={onCheck}
              style={({ pressed }) => [styles.check, (pressed || disabled || r.checking) && styles.dim]}>
              {r.checking ? <ActivityIndicator color={Colors.textLight} />
                : <Text style={styles.checkText}>Check discount</Text>}
            </Pressable>
          )}
        </>
      )}

      {!!r.error && <Text style={styles.error}>{r.error}</Text>}

      {r.quote && (
        <View style={styles.quote}>
          <Row label="Services" value={money(r.quote.subtotal)} />
          <Row label={`Points discount (${r.quote.points})`} value={'- ' + money(r.quote.discountAmount)} />
          <Row label="Total" value={money(r.quote.totalAmount)} bold />
          <Row label={offPeak ? 'Deposit recorded when you submit' : 'Deposit after the barber accepts'} value={money(r.quote.depositAmount)} />
          <Row label="Pay at the salon" value={money(r.quote.remaining)} />
          <Text style={styles.small}>
            Valid until {clock(r.quote.expiresAt)}. {offPeak ? 'Points are taken when you submit.' : 'Points are taken when you pay the deposit.'}
          </Text>
        </View>
      )}

      {/* Always reachable while points are chosen, whatever happened to the balance. */}
      {r.points > 0 && (
        <>
          {(!known || r.points > max) && <Text style={styles.muted}>{r.points} points are still selected.</Text>}
          <Pressable accessibilityRole="button" disabled={disabled} onPress={r.clear} hitSlop={6} style={styles.link}>
            <Text style={styles.linkText}>Don't use points</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}

function Row({ label, value, bold }) {
  return (
    <View style={styles.row}>
      <Text style={[styles.rowLabel, bold && styles.bold]}>{label}</Text>
      <Text style={[styles.rowValue, bold && styles.bold]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: 16, padding: 16, borderRadius: 18, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, gap: 8 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  title: { fontSize: 16, fontWeight: '800', color: Colors.text },
  muted: { fontSize: 13, color: Colors.textSecondary, lineHeight: 18, flexShrink: 1 },
  small: { fontSize: 12, color: Colors.textSecondary, marginTop: 4 },
  error: { fontSize: 13, color: Colors.error, lineHeight: 18 },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 18, marginVertical: 4 },
  step: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.accent },
  dim: { opacity: 0.45 },
  points: { minWidth: 110, textAlign: 'center', fontSize: 17, fontWeight: '800', color: Colors.text },
  check: { minHeight: 46, borderRadius: 14, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  checkText: { color: Colors.textLight, fontWeight: '700' },
  quote: { padding: 12, borderRadius: 14, backgroundColor: Colors.background, gap: 6 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  rowLabel: { fontSize: 13, color: Colors.textSecondary, flexShrink: 1 },
  rowValue: { fontSize: 13, color: Colors.text },
  bold: { fontWeight: '800', color: Colors.text },
  link: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' },
  linkText: { color: Colors.secondary, fontWeight: '700' },
});
