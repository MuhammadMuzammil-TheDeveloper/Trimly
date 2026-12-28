import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemedStyles } from '../../../theme/useTheme';
import useMotionEnabled from '../../../hooks/useMotionEnabled';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import useLoyalty from '../../../hooks/useLoyalty';

export const pointsText = value => value.toLocaleString('en-PK') + (Math.abs(value) === 1 ? ' point' : ' points');
export const bonusText = value => value === 1 ? '1 paid visit to your next bonus' : value + ' paid visits to your next bonus';

const localDate = value => new Date(value).toLocaleDateString('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Karachi',
});

function ReadState({ result, label, styles }) {
  if (result.loading) return <ActivityIndicator accessibilityLabel={'Loading ' + label} color={styles.meta.color} />;
  return (
    <View style={styles.row}>
      <Text accessibilityRole="alert" style={[styles.text, styles.grow]}>{result.error}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={'Retry ' + label} onPress={result.reload} style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
        <Text style={styles.label}>Retry</Text>
      </Pressable>
    </View>
  );
}

export default function Rewards({ account, summary, close, noticeOrder }) {
  const styles = useThemedStyles(makeStyles);
  const animate = useMotionEnabled();
  const { bottom } = useSafeAreaInsets();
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
    <Modal visible transparent animationType={animate ? 'slide' : 'none'} onRequestClose={close}>
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFillObject} accessible={false} onPress={close} />
        <View style={[styles.sheet, { paddingBottom: Math.max(bottom, 16) }]}>
          <View style={styles.handle} />
          <View style={styles.row}>
            <Text accessibilityRole="header" style={[styles.title, styles.grow]}>Trimly Rewards</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Refresh rewards" onPress={refresh}
              style={({ pressed }) => [styles.button, pressed && styles.pressed]} disabled={!!summary.loading || !!history.loading}>
              <Ionicons name="refresh" size={20} color={styles.title.color} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Close rewards" onPress={close} style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
              <Ionicons name="close" size={21} color={styles.title.color} />
            </Pressable>
          </View>
          <ScrollView key={page} style={styles.scroll} contentContainerStyle={styles.content}>
            {balance ? (
              <View style={styles.balance}>
                <Ionicons name="cut-outline" size={64} style={styles.art} accessible={false} />
                <Text style={styles.gold}>POINTS BALANCE</Text>
                <Text style={styles.amount}>{pointsText(balance.balance)}</Text>
                <Text style={styles.light}>Paid visits · {balance.completedCount}</Text>
                <Text style={styles.light}>{bonusText(balance.visitsUntilBonus)}</Text>
                {!!balance.nextExpiryAt && <Text style={styles.light}>Next expiry · {localDate(balance.nextExpiryAt)}</Text>}
              </View>
            ) : <ReadState styles={styles} label="balance" result={summary} />}
            <Text accessibilityRole="header" style={styles.heading}>Points history</Text>
            {page > last ? <ActivityIndicator color={styles.meta.color} /> : !history.data ? (
              <ReadState styles={styles} label="history" result={history} />
            ) : history.data.items.length === 0 ? (
              <Text style={styles.meta}>No points activity yet.</Text>
            ) : (
              <View style={styles.card}>
                {history.data.items.map((item, index) => (
                  <View key={item.id} style={[styles.row, styles.entry, index > 0 && styles.divider]}>
                    <View style={[styles.dot, item.points < 0 && styles.spent]}>
                      <Ionicons name={item.points < 0 ? 'arrow-down' : 'arrow-up'} size={17}
                        color={styles.label.color} accessible={false} />
                    </View>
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
                style={({ pressed }) => [styles.button, pressed && styles.pressed, page === 1 && styles.disabled]}>
                <Text style={styles.label}>Previous</Text>
              </Pressable>
              <Text style={styles.meta}>{page} of {pages}</Text>
              <Pressable accessibilityRole="button" disabled={page === pages} onPress={() => change(page + 1)}
                style={({ pressed }) => [styles.button, pressed && styles.pressed, page === pages && styles.disabled]}>
                <Text style={styles.label}>Next</Text>
              </Pressable>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

function makeStyles({ colors: c, typography: t, radius: r, minTouchSize, spacing: p, luxury: l }) {
  return {
    overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: c.photoShade },
    sheet: { maxHeight: '90%', backgroundColor: c.card, paddingHorizontal: p.lg,
      borderTopLeftRadius: 30, borderTopRightRadius: 30, gap: p.md },
    handle: { backgroundColor: c.cardDivider, width: 44, height: 5, borderRadius: 4, marginTop: p.md, alignSelf: 'center' },
    scroll: { flexShrink: 1 },
    content: { gap: p.md, paddingBottom: p.sm },
    row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: p.sm },
    grow: { flex: 1 },
    title: { ...t.heading, color: c.onCard },
    button: { minHeight: minTouchSize, minWidth: minTouchSize, paddingHorizontal: p.sm, alignItems: 'center',
      justifyContent: 'center', borderRadius: r.pill, flexShrink: 1 },
    disabled: { opacity: 0.45 },
    pressed: l.pressed,
    balance: { ...l.glass, borderRadius: r.card, padding: p.lg, gap: p.xs },
    art: { position: 'absolute', right: p.lg, top: p.lg, opacity: 0.18, color: c.warning,
      transform: [{ rotate: '-35deg' }] },
    gold: { ...t.caption, color: c.warning, letterSpacing: 1 },
    amount: { ...t.title, color: c.onChrome, marginBottom: p.xs },
    light: { ...t.body, color: c.onChrome },
    heading: { ...t.subheading, color: c.onCard, marginTop: p.sm },
    card: { paddingHorizontal: p.xs },
    entry: { paddingVertical: p.md },
    dot: { backgroundColor: c.success, padding: p.sm, borderRadius: r.pill },
    spent: { backgroundColor: c.warning },
    divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.cardDivider },
    values: { alignItems: 'flex-end', maxWidth: '46%' },
    text: { ...t.label, color: c.onCard },
    label: { ...t.label, color: c.onCard },
    meta: { ...t.caption, color: c.onCardMuted },
  };
}
