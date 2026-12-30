import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useThemedStyles } from '../../theme/useTheme';
import { money, niceCeiling, shortAmount, visits } from '../../utils/statisticsFormat';

const PLOT_HEIGHT = 150;

// A titled block of the report. Sections are told apart by space and one rule, not by boxes in boxes.
export function ReportSection({ title, note, children }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <Text style={styles.heading} accessibilityRole="header">{title}</Text>
        {!!note && <Text style={styles.note}>{note}</Text>}
      </View>
      <View style={styles.sheet}>{children}</View>
    </View>
  );
}

export function EmptyNote({ text }) {
  const styles = useThemedStyles(makeStyles);
  return <Text style={styles.empty}>{text}</Text>;
}

// One line of a ledger. `share` (0 to 1) draws how much of the whole this line is.
export function LedgerRow({ label, detail, value, share, tone, last }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.line, !last && styles.ruled]} accessible
      accessibilityLabel={[label, detail, value].filter(part => part !== undefined && part !== '').join(', ')}>
      <View style={styles.lineTop}>
        <View style={styles.lineText}>
          <Text style={styles.label}>{label}</Text>
          {!!detail && <Text style={styles.note}>{detail}</Text>}
        </View>
        <Text style={styles.value}>{value}</Text>
      </View>
      {share !== undefined && (
        <View style={styles.track}>
          <View style={[styles.fill, tone === 'lost' && styles.fillLost, tone === 'waiting' && styles.fillWaiting,
            { width: `${Math.round(share * 100)}%` }]} />
        </View>
      )}
    </View>
  );
}

// Earnings as bars on a scale that starts at zero. Tapping a bar reads its exact figures.
export function EarningsChart({ trend }) {
  const styles = useThemedStyles(makeStyles);
  const best = trend.reduce((top, item, index) => (item.revenue > trend[top].revenue ? index : top), 0);
  const [picked, setPicked] = useState(null);
  const shown = trend[picked ?? best];
  const ceiling = niceCeiling(trend[best].revenue);
  const crowded = trend.length > 7;

  return (
    <View style={styles.chart}>
      <Text style={styles.readout} accessibilityLiveRegion="polite">
        {shown.label}: {money(shown.revenue)} from {visits(shown.appointments)}
      </Text>
      <View style={styles.plotRow}>
        <View style={styles.axis}>
          {[ceiling, ceiling / 2, 0].map(mark => <Text key={mark} style={styles.axisText}>{shortAmount(mark)}</Text>)}
        </View>
        <View style={styles.plot}>
          {[0, 0.5, 1].map(level => <View key={level} style={[styles.grid, { top: level * PLOT_HEIGHT }]} />)}
          {trend.map((item, index) => (
            <Pressable key={`${item.label}-${index}`} style={styles.column} onPress={() => setPicked(index)}
              accessibilityRole="button" accessibilityState={{ selected: index === (picked ?? best) }}
              accessibilityLabel={`${item.label}: ${money(item.revenue)}, ${visits(item.appointments)}`}>
              <View style={styles.barArea}>
                <View style={[styles.bar, index === (picked ?? best) && styles.barPicked,
                  { height: item.revenue ? Math.max((item.revenue / ceiling) * PLOT_HEIGHT, 3) : 0 }]} />
              </View>
              <Text style={[styles.tick, crowded && styles.tickCrowded]} numberOfLines={1}>{item.label}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  );
}

function makeStyles({ colors: c, typography: t, spacing: p, radius: r, luxury: l }) {
  return {
    section: { marginTop: p.xl },
    head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: p.sm,
      marginBottom: p.sm },
    heading: { ...t.label, fontSize: 15, fontWeight: '800', color: c.onCard },
    sheet: { ...l.panel, backgroundColor: l.paper, borderRadius: r.md, borderWidth: 1, borderColor: c.cardDivider,
      paddingHorizontal: p.lg },
    empty: { ...t.caption, color: c.onCardMuted, textAlign: 'center', paddingVertical: p.xl },
    note: { ...t.caption, fontSize: 12, color: c.onCardMuted },

    line: { paddingVertical: p.md },
    ruled: { borderBottomWidth: 1, borderColor: c.cardDivider },
    lineTop: { flexDirection: 'row', alignItems: 'center', gap: p.md },
    lineText: { flex: 1 },
    label: { ...t.label, fontSize: 14, color: c.onCard },
    value: { ...t.label, fontSize: 14, fontWeight: '800', color: c.onCard, fontVariant: ['tabular-nums'] },
    track: { height: 4, borderRadius: 2, marginTop: p.sm, backgroundColor: l.canvas, overflow: 'hidden' },
    fill: { height: 4, borderRadius: 2, backgroundColor: l.gold },
    fillLost: { backgroundColor: c.onError },
    fillWaiting: { backgroundColor: c.onInfo },

    chart: { paddingVertical: p.lg },
    readout: { ...t.label, fontSize: 13, color: c.onCard, marginBottom: p.lg },
    plotRow: { flexDirection: 'row', gap: p.sm },
    axis: { height: PLOT_HEIGHT + 14, marginTop: -7, justifyContent: 'space-between', alignItems: 'flex-end' },
    axisText: { ...t.caption, fontSize: 10, lineHeight: 14, color: c.onCardMuted },
    plot: { flex: 1, flexDirection: 'row' },
    grid: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: c.cardDivider, opacity: 0.6 },
    column: { flex: 1, alignItems: 'center' },
    barArea: { height: PLOT_HEIGHT, width: '100%', alignItems: 'center', justifyContent: 'flex-end' },
    bar: { width: '56%', maxWidth: 26, borderTopLeftRadius: 3, borderTopRightRadius: 3, backgroundColor: l.gold },
    barPicked: { backgroundColor: c.onCard },
    tick: { ...t.caption, fontSize: 11, color: c.onCardMuted, marginTop: p.xs },
    tickCrowded: { fontSize: 9 },
  };
}
