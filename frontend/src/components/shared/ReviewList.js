import { ui, touch } from '../../theme/luxury';
import React, { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Colors from '../../constants/Colors';
import { canEdit, ratingSummary, reviewDate } from '../../services/reviewService';
import useReviewPage from '../../hooks/useReviewPage';
import ReviewEditor from './ReviewEditor';

export function ReviewPager({ page, pages, change }) {
  if (pages <= 1) return null;
  return (
    <View style={styles.row}>
      <Pressable accessibilityRole="button" disabled={page <= 1} onPress={() => change(page - 1)} style={touch(styles.button)}>
        <Text style={[styles.action, page <= 1 && styles.disabled]}>Previous</Text>
      </Pressable>
      <Text style={styles.meta}>{page} of {pages}</Text>
      <Pressable accessibilityRole="button" disabled={page >= pages} onPress={() => change(page + 1)} style={touch(styles.button)}>
        <Text style={[styles.action, page >= pages && styles.disabled]}>Next</Text>
      </Pressable>
    </View>
  );
}

export default function ReviewList({ account, kind, id, title, close }) {
  const [editing, setEditing] = useState(null);
  const { page, pages, change, loading, error, reload, reviews, stats } = useReviewPage(kind, id);
  const mine = kind === 'mine';
  const finish = () => { setEditing(null); reload(); };
  if (editing) {
    return <ReviewEditor account={account} review={editing}
      close={() => setEditing(null)} refresh={reload} saved={finish} />;
  }
  return (
    <Modal visible transparent animationType="slide" onRequestClose={close}>
      <View style={styles.overlay}>
        <Pressable style={touch(StyleSheet.absoluteFillObject)} onPress={close} accessible={false} />
        <View style={styles.sheet}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{title}</Text>
              {!mine && !error && !loading && <Text style={styles.meta}>{ratingSummary(stats)}</Text>}
            </View>
            <Pressable accessibilityLabel="Refresh reviews" disabled={loading} onPress={reload} style={touch(styles.button)}>
              <Ionicons name="refresh" size={20} color={Colors.primary} />
            </Pressable>
            <Pressable accessibilityLabel="Close reviews" onPress={close} style={touch(styles.button)}>
              <Ionicons name="close" size={22} color={Colors.primary} />
            </Pressable>
          </View>
          {loading ? <ActivityIndicator color={Colors.secondary} /> : error ? (
            <View style={styles.card}>
              <Text style={styles.comment}>{error}</Text>
              <Pressable onPress={reload} style={touch(styles.button)}><Text style={styles.action}>Retry</Text></Pressable>
            </View>
          ) : (
            <ScrollView key={page} style={{ flexShrink: 1 }}>
              {!reviews.length && <Text style={styles.meta}>{mine
                ? 'You can review completed visits in Bookings under Past.' : 'No reviews yet.'}</Text>}
              {reviews.map(item => (
                <View key={item._id} style={styles.card}>
                  <View style={styles.row}>
                    <Text style={styles.rating}>★ {item.rating}/5</Text>
                    <Text style={styles.meta}>{reviewDate(item.createdAt)}</Text>
                  </View>
                  {!!item.comment && <Text style={styles.comment}>{item.comment}</Text>}
                  {mine && canEdit(item) && (
                    <Pressable style={touch(styles.button)} onPress={() => setEditing(item)}>
                      <Text style={styles.action}>Edit review</Text>
                    </Pressable>
                  )}
                </View>
              ))}
            </ScrollView>
          )}
          <ReviewPager page={page} pages={pages} change={change} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: { maxHeight: '86%', padding: 18, paddingBottom: 32, gap: 14, ...ui.sheet },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  card: { padding: 16, gap: 10, marginBottom: 10, ...ui.card },
  title: { fontSize: 20, fontWeight: '700', color: Colors.primary },
  meta: { fontSize: 13, lineHeight: 20, color: Colors.textSecondary },
  rating: { fontWeight: '700', color: Colors.text, fontSize: 15 },
  comment: { fontSize: 14, color: Colors.text, lineHeight: 21 },
  action: { color: Colors.primary, fontWeight: '600' },
  button: {
    alignSelf: 'flex-start',
    paddingHorizontal: 14,
    backgroundColor: Colors.surfaceSecondary,
    minHeight: ui.minTouchSize,
    justifyContent: "center",
    borderRadius: ui.radius.pill,
  },
  disabled: { opacity: 0.45 },
});
