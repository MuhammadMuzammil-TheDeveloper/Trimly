import { ui, touch } from '../../theme/luxury';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Colors from '../../constants/Colors';
import { PERIODS, axisLabel, axisTicks, pkr, visits } from '../../utils/ownerAnalytics';

const PLOT = 140;
// Axis text stops growing here. The same values are in the reading line and the list, which follow the phone's font size.
const AXIS_SCALE = 1.3;

const Notice = ({ title, message, onRetry }) => (
  <View style={styles.card}>
    <Text style={styles.cardTitle} accessibilityRole="header">{title}</Text>
    <Text style={styles.note}>{message}</Text>
    {onRetry && (
      <Pressable style={touch(styles.textButton)} onPress={onRetry} accessibilityRole="button">
        <Text style={styles.textButtonText}>Try again</Text>
      </Pressable>
    )}
  </View>
);

const Step = ({ icon, label, disabled, onPress }) => (
  <Pressable style={touch(styles.step)} onPress={onPress} disabled={disabled} accessibilityRole="button"
    accessibilityLabel={label} accessibilityState={{ disabled }}>
    <Ionicons name={icon} size={20} color={disabled ? Colors.border : Colors.text} />
  </Pressable>
);

// One measure on its own scale. The chosen bar is shared, so both charts read the same day, week or month.
const TrendChart = ({ title, trend, field, format, whole, unit, chosen, onChoose, width, scale }) => {
  const values = trend.map(row => row[field]);
  const ticks = axisTicks(Math.max(...values), whole);
  const top = ticks[0];
  const best = values.indexOf(Math.max(...values));
  const last = trend.length - 1;

  const axis = Math.round(38 * scale);
  // Page padding, card padding and border, then the axis.
  const column = (width - 40 - 34 - axis) / trend.length;
  const longest = Math.max(...trend.map(row => row.label.length));
  // Skip labels that would touch, counting back from the newest so it always keeps its own.
  const every = Math.min(trend.length, Math.max(1, Math.ceil((longest * 6.2 * scale + 3) / column)));

  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle} accessibilityRole="header">{title}</Text>

      <View style={styles.reading}>
        <View style={styles.readingText} accessible accessibilityLiveRegion="polite"
          accessibilityLabel={`${trend[chosen].label}, ${format(values[chosen])}`}>
          <Text style={styles.readingLabel}>{trend[chosen].label}</Text>
          <Text style={styles.readingValue}>{format(values[chosen])}</Text>
        </View>
        <Step icon="chevron-back" label={`Previous ${unit}`} disabled={chosen === 0} onPress={() => onChoose(chosen - 1)} />
        <Step icon="chevron-forward" label={`Next ${unit}`} disabled={chosen === last} onPress={() => onChoose(chosen + 1)} />
      </View>

      <View accessible accessibilityRole="image"
        accessibilityLabel={`Bar chart, ${title}. ${trend.length} ${unit}s, ${trend[0].label} to ${trend[last].label}. ` +
          `Highest: ${trend[best].label}, ${format(values[best])}.`}>
        <View style={styles.plot}>
          <View style={[styles.axis, { width: axis }]}>
            {ticks.map(tick => (
              <Text key={tick} testID="tick" numberOfLines={1} maxFontSizeMultiplier={AXIS_SCALE}
                style={[styles.tick, { bottom: (top ? (tick / top) * PLOT : 0) - 8 * scale, lineHeight: 16 }]}>
                {axisLabel(tick, top)}
              </Text>
            ))}
          </View>
          <View style={styles.bars}>
            {ticks.map(tick => (
              <View key={tick} style={[styles.line, tick === 0 && styles.baseline, { bottom: top ? (tick / top) * PLOT : 0 }]} />
            ))}
            {trend.map((row, index) => (
              <Pressable key={index} style={touch(styles.column)} onPress={() => onChoose(index)} accessible={false}
                importantForAccessibility="no">
                {values[index] > 0 && (
                  <View style={[styles.bar, index === chosen && styles.barChosen,
                    { height: Math.max((values[index] / top) * PLOT, 3) }]} />
                )}
              </Pressable>
            ))}
          </View>
        </View>
        <View style={[styles.labels, { marginLeft: axis }]}>
          {trend.map((row, index) => (
            <View key={index} style={styles.labelSlot}>
              {(last - index) % every === 0 && (
                <Text testID="bucket" numberOfLines={1} maxFontSizeMultiplier={AXIS_SCALE}
                  style={[styles.label, { width: column * every }, index === chosen && styles.labelChosen]}>
                  {row.label}
                </Text>
              )}
            </View>
          ))}
        </View>
      </View>
    </View>
  );
};

// Both charts come from the one revenueTrend the server sent, in its order.
export default function SalonTrends({ trend, issue, period, onRetry }) {
  const { width, fontScale } = useWindowDimensions();
  const [picked, setPicked] = useState(null);
  const [listed, setListed] = useState(false);
  const { title, unit } = PERIODS[period];

  if (issue === 'MISMATCH') {
    return (
      <Notice title="These figures do not match" onRetry={onRetry}
        message="The server's totals do not match its chart for this period, so booking value, completed visits and both charts are hidden." />
    );
  }
  if (issue || !trend) {
    return (
      <Notice title="Charts are unavailable" onRetry={onRetry}
        message="The chart figures for this period were missing or incomplete, so no chart is drawn." />
    );
  }
  if (trend.every(row => row.appointments === 0 && row.revenue === 0)) {
    return (
      <Notice title={`No completed visits in the ${title.toLowerCase()}`}
        message="When a visit is marked as completed, it and its booking value appear here." />
    );
  }

  const shared = { trend, unit, width, scale: Math.min(Math.max(fontScale || 1, 1), AXIS_SCALE),
    chosen: picked ?? trend.length - 1, onChoose: setPicked };
  return (
    <>
      <TrendChart {...shared} title="Completed booking value (PKR)" field="revenue" format={pkr} />
      <TrendChart {...shared} title="Completed visits" field="appointments" format={visits} whole />

      <View style={styles.card}>
        <Pressable style={touch(styles.listToggle)} onPress={() => setListed(!listed)} accessibilityRole="button"
          accessibilityState={{ expanded: listed }}>
          <Text style={styles.textButtonText}>{listed ? 'Hide all values' : 'Show all values'}</Text>
          <Ionicons name={listed ? 'chevron-up' : 'chevron-down'} size={18} color={Colors.text} />
        </Pressable>
        {listed && (
          <>
            <View style={styles.row} importantForAccessibility="no-hide-descendants">
              <Text style={[styles.cellLabel, styles.head]}>{unit[0].toUpperCase() + unit.slice(1)}</Text>
              <Text style={[styles.cellValue, styles.head]}>Booking value</Text>
              <Text style={[styles.cellCount, styles.head]}>Visits</Text>
            </View>
            {trend.map((row, index) => (
              <View key={index} testID="trend-row" style={styles.row} accessible
                accessibilityLabel={`${row.label}, ${pkr(row.revenue)}, ${visits(row.appointments)}`}>
                <Text style={styles.cellLabel}>{row.label}</Text>
                <Text style={styles.cellValue}>{pkr(row.revenue)}</Text>
                <Text style={styles.cellCount}>{row.appointments}</Text>
              </View>
            ))}
          </>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, marginBottom: 16, borderWidth: 1, borderColor: Colors.border, ...ui.card },
  cardTitle: { fontSize: 16, fontWeight: '700', color: Colors.text },
  note: { marginTop: 6, fontSize: 14, lineHeight: 20, color: Colors.textSecondary },
  textButton: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', marginTop: 6 },
  textButtonText: { fontSize: 14, fontWeight: '700', color: Colors.text },

  reading: { flexDirection: 'row', alignItems: 'center', marginTop: 4, marginBottom: 14, marginRight: -10 },
  readingText: { flex: 1 },
  readingLabel: { fontSize: 13, color: Colors.textSecondary },
  readingValue: { marginTop: 1, fontSize: 20, fontWeight: '700', color: Colors.text },
  step: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },

  plot: { flexDirection: 'row', height: PLOT + 10, alignItems: 'flex-end' },
  axis: { height: PLOT },
  tick: { position: 'absolute', left: 0, right: 8, textAlign: 'right', fontSize: 11, color: Colors.textSecondary, fontVariant: ['tabular-nums'] },
  bars: { flex: 1, height: PLOT, flexDirection: 'row' },
  line: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: Colors.surfaceSecondary },
  baseline: { backgroundColor: Colors.textMuted },
  column: { flex: 1, height: PLOT, alignItems: 'center', justifyContent: 'flex-end' },
  bar: { width: '62%', maxWidth: 24, borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: Colors.secondary },
  barChosen: { backgroundColor: Colors.primary },
  labels: { flexDirection: 'row', marginTop: 6 },
  labelSlot: { flex: 1, alignItems: 'center' },
  label: { textAlign: 'center', fontSize: 11, lineHeight: 16, color: Colors.textSecondary },
  labelChosen: { fontWeight: '700', color: Colors.text },

  listToggle: { minHeight: 44, marginVertical: -8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  row: { flexDirection: 'row', gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: Colors.surfaceSecondary },
  head: { fontSize: 13, fontWeight: '400', color: Colors.textSecondary },
  cellLabel: { flex: 3, fontSize: 14, color: Colors.text },
  cellValue: { flex: 5, textAlign: 'right', fontSize: 14, fontWeight: '600', color: Colors.text, fontVariant: ['tabular-nums'] },
  cellCount: { flex: 2, textAlign: 'right', fontSize: 14, fontWeight: '600', color: Colors.text, fontVariant: ['tabular-nums'] },
});
