const test = require('node:test');
const assert = require('node:assert/strict');
const { loader, settle, hookRuntime, expand, words, labelled, nodes } = require('./support/ui.cjs');

const report = period => ({
  period, from: '2026-12-23T19:00:00.000Z', to: '2026-12-31T18:59:59.999Z',
  summary: { totalAppointments: 5, completedAppointments: 3, cancelledAppointments: 1, noShowAppointments: 1,
    rejectedAppointments: 0, expiredAppointments: 0, pendingRequests: 0, upcomingAppointments: 0,
    totalRevenue: 1500, averageBookingValue: 500, uniqueCustomers: 2, completionRate: 60 },
  revenueTrend: [{ label: 'Mon', revenue: 500, appointments: 1 }, { label: 'Tue', revenue: 1000, appointments: 2 }],
  peakHours: [{ label: '2 PM', appointments: 4 }],
  topServices: [{ name: 'Beard Trim', appointments: 3, revenue: 1500 }],
  rating: { average: 4.75, count: 8 },
});

function screen(reply) {
  const h = hookRuntime();
  const asked = [];
  const colors = {};
  const load = loader({
    react: h.react,
    'react-native': { ActivityIndicator: 'ActivityIndicator', Pressable: 'Pressable', RefreshControl: 'RefreshControl',
      ScrollView: 'ScrollView', StatusBar: 'StatusBar', Text: 'Text', View: 'View',
      Animated: { View: 'View', Value: class { setValue() {} }, timing: () => ({ start() {}, stop() {} }) } },
    'react-native-safe-area-context': { SafeAreaView: 'View' },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'components/ui/Controls': { SegmentedTabs: 'SegmentedTabs' },
    'hooks/useMotionEnabled': { __esModule: true, default: () => false },
    'theme/useTheme': { useTheme: () => ({ motion: {} }), useThemedStyles: make => make({ colors, typography: {},
      spacing: {}, radius: {}, luxury: { glass: {}, panel: {} } }) },
    'store/useAuthStore': { __esModule: true, default: select => select({ token: 't' }) },
    'services/statisticsService': { __esModule: true, getErrorMessage: e => e.message,
      default: { getBarberStatistics: async (token, period) => { asked.push(period); return reply(period); } } },
  });
  const view = h.mount(load('screens/shared/statistics/StatisticsScreen').default, { navigation: { goBack() {} } });
  const tree = async () => expand(await settle(view), ['ReportSection', 'LedgerRow', 'EmptyNote']);
  const chart = node => {
    const inner = h.mount(node.type, node.props);
    return async () => expand(await settle(inner), []);
  };
  return { tree, asked, chart };
}

test('each period shows the figures the server sent', async () => {
  const s = screen(report);
  let tree = await s.tree();
  const text = words(tree).replace(/\s+/g, ' ');
  for (const part of ['Rs. 1,500', '24 Dec to 30 Dec 2026', '3 visits completed, Rs. 500 on average', '60%',
    '4.8 ★', '2 PM', 'Beard Trim']) assert.ok(text.includes(part), part);
  const bars = s.chart(nodes(tree).find(n => n.type?.name === 'EarningsChart'));
  let chart = await bars();
  assert.match(words(chart).replace(/\s+/g, ' '), /Tue ?: Rs\. 1,000 from 2 visits/);
  labelled(chart, /^Mon: Rs\. 500, 1 visit$/).props.onPress();
  chart = await bars();
  assert.match(words(chart).replace(/\s+/g, ' '), /Mon ?: Rs\. 500 from 1 visit/);
  const lines = nodes(tree).map(n => n.props.accessibilityLabel).filter(Boolean);
  assert.ok(lines.includes('Cancelled, 1') && lines.includes('No-show, 1'), lines.join(' | '));
  nodes(tree).find(n => n.type === 'SegmentedTabs').props.onChange('year');
  tree = await s.tree();
  assert.deepEqual(s.asked, ['week', 'year']);
});

test('nothing earned and a failed read are both said plainly', async () => {
  const empty = screen(period => ({ period, summary: { totalAppointments: 0 }, revenueTrend: [] }));
  assert.match(words(await empty.tree()), /No completed bookings in this period\.[\s\S]*No data yet\./);
  const failed = screen(() => { throw new Error('Offline.'); });
  assert.match(words(await failed.tree()), /Offline\.[\s\S]*Try again/);
});
