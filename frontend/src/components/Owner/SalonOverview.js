import { ui } from '../../theme/luxury';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Colors from '../../constants/Colors';
import { pkr } from '../../utils/ownerAnalytics';

const Figure = ({ label, note, value }) => (
  <View style={styles.row} accessible accessibilityLabel={[label, value, note].filter(Boolean).join(', ')}>
    <View style={styles.rowText}>
      <Text style={styles.label}>{label}</Text>
      {!!note && <Text style={styles.note}>{note}</Text>}
    </View>
    <Text style={styles.value}>{value}</Text>
  </View>
);

const ratingOf = rating => {
  if (!rating) return { value: 'Unavailable' };
  if (rating.count === 0) return { value: 'No ratings yet' };
  return { value: `${rating.average.toFixed(1)} / 5`, note: `${rating.count} ${rating.count === 1 ? 'rating' : 'ratings'}, all time` };
};

// The server's totals for the period. Contradictory ones are not shown; the notice below says why.
export default function SalonOverview({ analytics }) {
  const hidden = analytics.chartIssue === 'MISMATCH';
  const count = value => value.toLocaleString('en-PK');
  return (
    <View style={styles.card}>
      <View accessible>
        <Text style={styles.heroLabel}>Completed booking value (PKR)</Text>
        <Text style={styles.hero}>{hidden ? 'Unavailable' : pkr(analytics.totalRevenue)}</Text>
        <Text style={styles.heroNote}>
          After discounts, including balances customers have not paid yet. This is not cash received.
        </Text>
      </View>
      <Figure label="Completed visits" value={hidden ? 'Unavailable' : count(analytics.completedAppointments)} />
      <Figure label="Total appointments" note="Every status, up to tomorrow" value={count(analytics.totalAppointments)} />
      <Figure label="Average rating" {...ratingOf(analytics.rating)} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginBottom: 16,
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 4,
    borderRadius: 16,
    ...ui.glass,
  },
  heroLabel: { fontSize: 14, color: Colors.surfaceSecondary },
  hero: { marginTop: 4, fontSize: 30, fontWeight: '700', color: Colors.accent },
  heroNote: { marginTop: 6, marginBottom: 14, fontSize: 13, lineHeight: 19, color: Colors.surfaceSecondary },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 10,
    borderTopWidth: 1, borderTopColor: Colors.borderDark },
  rowText: { flex: 1 },
  label: { fontSize: 14, color: Colors.textLight },
  note: { marginTop: 2, fontSize: 12, color: Colors.textMuted },
  value: { flexShrink: 1, textAlign: 'right', fontSize: 17, fontWeight: '700', color: Colors.textLight },
});
