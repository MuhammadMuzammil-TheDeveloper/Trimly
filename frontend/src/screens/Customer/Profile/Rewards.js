import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Colors from '../../../constants/Colors';
import useLoyalty from '../../../hooks/useLoyalty';

export const pointsText = value => value.toLocaleString('en-PK') + (Math.abs(value) === 1 ? ' point' : ' points');
export const bonusText = value => value === 1 ? '1 paid visit to your next bonus' : value + ' paid visits to your next bonus';

const localDate = value => new Date(value).toLocaleDateString('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Karachi',
});

function ReadState({ result, label }) {
  if (result.loading) return <ActivityIndicator accessibilityLabel={'Loading ' + label} color={Colors.secondary} />;
  return (
    <View style={styles.row}>
      <Text accessibilityRole="alert" style={[styles.text, styles.grow]}>{result.error}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={'Retry ' + label} onPress={result.reload} style={styles.button}>
        <Text style={styles.label}>Retry</Text>
      </Pressable>
    </View>
  );
}

export default function Rewards({ account, summary, close, noticeOrder }) {
  const [page, change] = useState(1);
  const history = useLoyalty(account, page);
  const balance = summary.data;
  const pages = history.data?.totalPages;
  const last = Math.max(1, pages ?? page);
  useEffect(() => {
    if (page > last) change(last);
  }, [page, last]);
  // A loyalty notice opened while this is already showing starts again at the newest entry.
  useEffect(() => {
    if (!noticeOrder) return;
    if (page === 1) history.refreshAfter(noticeOrder);
    else change(1);
  }, [noticeOrder]);

  const refresh = () => {
    summary.reload();
    if (page === 1) history.reload();
    else change(1);
  };
  return (
    <Modal visible transparent animationType="slide" onRequestClose={close}>
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFillObject} accessible={false} onPress={close} />
        <View style={styles.sheet}>
          <View style={styles.row}>
            <Text accessibilityRole="header" style={[styles.title, styles.grow]}>Trimly Rewards</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Refresh rewards" onPress={refresh}
              style={styles.button} disabled={!!summary.loading || !!history.loading}>
              <Ionicons name="refresh" size={20} color={Colors.primary} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Close rewards" onPress={close} style={styles.button}>
              <Ionicons name="close" size={21} color={Colors.primary} />
            </Pressable>
          </View>
          <ScrollView key={page} style={styles.scroll} contentContainerStyle={styles.content}>
            {balance ? (
              <View style={styles.balance}>
                <Text style={styles.gold}>POINTS BALANCE</Text>
                <Text style={styles.amount}>{pointsText(balance.balance)}</Text>
                <Text style={styles.light}>Paid visits · {balance.completedCount}</Text>
                <Text style={styles.light}>{bonusText(balance.visitsUntilBonus)}</Text>
                {!!balance.nextExpiryAt && <Text style={styles.light}>Next expiry · {localDate(balance.nextExpiryAt)}</Text>}
              </View>
            ) : <ReadState label="balance" result={summary} />}
            <Text accessibilityRole="header" style={styles.heading}>Points history</Text>
            {page > last ? <ActivityIndicator color={Colors.secondary} /> : !history.data ? (
              <ReadState label="history" result={history} />
            ) : history.data.items.length === 0 ? (
              <Text style={styles.meta}>No points activity yet.</Text>
            ) : (
              <View style={styles.card}>
                {history.data.items.map((item, index) => (
                  <View key={item.id} style={[styles.row, styles.entry, index > 0 && styles.divider]}>
                    <View style={styles.grow}>
                      <Text style={styles.text}>{item.title}</Text>
                      <Text style={styles.meta}>{item.createdAt ? localDate(item.createdAt) : 'Date unavailable'}</Text>
                    </View>
                    <View style={styles.values}>
                      <Text style={styles.label}>{item.points > 0 ? '+' : ''}{pointsText(item.points)}</Text>
                      <Text style={styles.meta}>Balance {item.balanceAfter.toLocaleString('en-PK')}</Text>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </ScrollView>
          {pages > 1 && page <= pages && (
            <View style={styles.row}>
              <Pressable accessibilityRole="button" disabled={page === 1} onPress={() => change(page - 1)}
                style={[styles.button, page === 1 && styles.disabled]}>
                <Text style={styles.label}>Previous</Text>
              </Pressable>
              <Text style={styles.meta}>{page} of {pages}</Text>
              <Pressable accessibilityRole="button" disabled={page === pages} onPress={() => change(page + 1)}
                style={[styles.button, page === pages && styles.disabled]}>
                <Text style={styles.label}>Next</Text>
              </Pressable>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { maxHeight: '88%', backgroundColor: Colors.background, padding: 18, paddingBottom: 32,
    borderTopLeftRadius: 22, borderTopRightRadius: 22, gap: 14 },
  scroll: { flexShrink: 1 },
  content: { gap: 12, paddingBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  grow: { flex: 1 },
  title: { fontSize: 20, fontWeight: '700', color: Colors.primary },
  button: { minHeight: 44, minWidth: 44, paddingHorizontal: 12, alignItems: 'center',
    justifyContent: 'center', backgroundColor: Colors.surfaceSecondary, borderRadius: 12 },
  disabled: { opacity: 0.45 },
  balance: { backgroundColor: Colors.backgroundDark, borderRadius: 18, padding: 20, gap: 5 },
  gold: { color: Colors.accent, fontSize: 11, letterSpacing: 1, fontWeight: '700' },
  amount: { color: Colors.textLight, fontFamily: 'serif', fontSize: 28, marginBottom: 6 },
  light: { color: Colors.textLight, fontSize: 14 },
  heading: { color: Colors.text, fontWeight: '700', fontSize: 17, marginTop: 4 },
  card: { borderRadius: 14, backgroundColor: Colors.surface, paddingHorizontal: 14 },
  entry: { paddingVertical: 14 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.border },
  values: { alignItems: 'flex-end', maxWidth: '48%' },
  text: { fontSize: 14, lineHeight: 20, color: Colors.text },
  label: { fontWeight: '700', color: Colors.text, fontSize: 14 },
  meta: { color: Colors.textSecondary, fontSize: 13, lineHeight: 20 },
});
