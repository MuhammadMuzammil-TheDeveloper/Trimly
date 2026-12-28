import { ui } from '../../../theme/luxury';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Colors from '../../../constants/Colors';
import ownerService from '../../../services/ownerService';
import useAuthStore from '../../../store/useAuthStore';
import { messageOf } from '../../../utils/responseUtils';

const amount = value => 'Rs ' + value.toLocaleString('en-US');
const timestamp = value => {
  const date = value && new Date(value);
  if (!date || !Number.isFinite(date.getTime())) return 'Time unavailable';
  return date.toLocaleString('en-GB', {
    timeZone: 'Asia/Karachi', day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
  }) + ' PKT';
};

export default function PriceHistory({ branchId, service, close, current }) {
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const id = service._id;

  useEffect(() => {
    let active = true;
    if (!current()) return;
    setResult(null);
    setError('');
    ownerService.getPriceHistory(useAuthStore.getState().token, branchId, id, page)
      .then(data => {
        if (!active || !current()) return;
        if (page > Math.max(1, data.totalPages)) setPage(Math.max(1, data.totalPages));
        else setResult(data);
      })
      .catch(err => {
        if (active && current()) setError(messageOf(err, 'Could not load price history.'));
      });
    return () => { active = false; };
  }, [branchId, current, id, page, retry]);

  const pages = result?.totalPages;
  return (
    <Modal transparent animationType="slide" visible onRequestClose={close}>
      <View style={styles.overlay}>
        <TouchableOpacity style={StyleSheet.absoluteFillObject} onPress={close} accessible={false} />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Price history</Text>
              <Text style={styles.subtitle}>{service.name}</Text>
            </View>
            <TouchableOpacity onPress={close} accessibilityLabel="Close price history" accessibilityRole="button" style={styles.button}>
              <Ionicons name="close" color={Colors.primary} size={22} />
            </TouchableOpacity>
          </View>
          {error ? (
            <View style={styles.center}>
              <Text style={styles.subtitle}>{error}</Text>
              <TouchableOpacity style={styles.button} onPress={() => setRetry(n => n + 1)}>
                <Text style={styles.action}>Try again</Text>
              </TouchableOpacity>
            </View>
          ) : !result || Number(result.page) !== page ? (
            <ActivityIndicator style={styles.center} color={Colors.secondary} />
          ) : (
            <ScrollView key={page} style={{ flexShrink: 1 }}>
              {!result.history.length && <Text style={styles.subtitle}>No price changes recorded yet.</Text>}
              {result.history.map(row => (
                <View key={row._id} style={styles.row}>
                  <Text style={styles.price}>
                    {row.oldPrice === 0 || row.oldPrice === null ? 'Initial price' : amount(row.oldPrice)}
                    {' → '}{amount(row.newPrice)}
                  </Text>
                  <Text style={styles.subtitle}>{timestamp(row.changedAt)} · {row.changedBy?.name || 'System'}</Text>
                </View>
              ))}
            </ScrollView>
          )}
          {pages > 1 && Number(result.page) === page && (
            <View style={styles.header}>
              <TouchableOpacity disabled={page === 1} style={styles.button} onPress={() => setPage(page - 1)}>
                <Text style={[styles.action, page === 1 && styles.disabled]}>Previous</Text>
              </TouchableOpacity>
              <Text style={styles.subtitle}>{page} of {pages}</Text>
              <TouchableOpacity disabled={page === pages} style={styles.button} onPress={() => setPage(page + 1)}>
                <Text style={[styles.action, page === pages && styles.disabled]}>Next</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.58)' },
  sheet: { maxHeight: '85%', padding: 22, paddingBottom: 32, gap: 12, ...ui.sheet },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  title: { fontSize: 22, fontWeight: '700', color: Colors.primary },
  subtitle: { fontSize: 13, lineHeight: 20, color: Colors.textSecondary },
  center: { paddingVertical: 24, gap: 12, alignItems: 'center' },
  row: { borderTopWidth: 1, borderColor: Colors.border, paddingVertical: 14, gap: 5 },
  price: { fontSize: 16, color: Colors.primary, fontWeight: '700' },
  button: {
    paddingHorizontal: 12,
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: ui.radius.pill,
    minHeight: ui.minTouchSize,
    justifyContent: "center",
  },
  action: { fontWeight: '600', color: Colors.primary },
  disabled: { opacity: 0.4 },
});
