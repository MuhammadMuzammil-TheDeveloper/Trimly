const test = require('node:test');
const assert = require('node:assert/strict');
const { loader, settle, hookRuntime, expand, words, labelled, pressText, nodes } = require('./support/ui.cjs');

function screen(t, status = 'PENDING_BARBER') {
  const h = hookRuntime();
  const run = [], alerts = [], warned = [];
  t.mock.method(global, 'setInterval', () => 0);
  const booking = { bookingId: 'b1', barberId: 'me', status, date: '2026-12-31', startTime: '10:00', endTime: '10:30',
    totalDuration: 30, totalAmount: 400, depositAmount: 120, customer: { name: 'Ahmed Raza', phone: '03001234567' },
    branch: { name: "AT Men's Saloon", address: 'Korangi' },
    services: [{ serviceId: 's1', name: 'Beard Trim', price: 400, durationMinutes: 30 }] };
  const colors = {};
  const load = loader({
    react: h.react,
    'react-native': { View: 'View', Text: 'Text', Image: 'Image', ScrollView: 'ScrollView', Pressable: 'Pressable',
      TextInput: 'TextInput', ActivityIndicator: 'ActivityIndicator', StatusBar: 'StatusBar', Alert: { alert: (...a) => alerts.push(a) } },
    'react-native-safe-area-context': { SafeAreaView: 'View' },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    '@react-navigation/native': (() => {
      const navigation = { goBack() {}, isFocused: () => true };
      const route = { params: { bookingId: 'b1' } };
      return { useNavigation: () => navigation, useRoute: () => route };
    })(),
    'store/useNotificationStore': { __esModule: true, default: { getState: () => ({ notifications: [] }) } },
    'services/appointmentActions': { actionError: () => '', barberDetail: async () => booking,
      requestDeadline: () => Date.now() + 90000 },
    'hooks/useBarberAction': { __esModule: true, default: () => ({ run: (...a) => run.push(a), working: false,
      current: () => true, owner: 'me' }) },
    'utils/serverClock': { serverNow: () => Date.now() },
    'utils/toast': { toast: { warning: m => warned.push(m), success() {} } },
    'utils/salonMap': { initialsOf: () => 'AR' },
    'theme/useTheme': { useThemedStyles: make => make({ colors, typography: {}, spacing: {}, radius: {},
      luxury: { panel: {} } }) },
  });
  const view = h.mount(load('screens/Barber/BookingRequestDetailsScreen').default, {});
  return { tree: async () => expand(await settle(view), ['RowGroup', 'InfoRow']), run, alerts, warned };
}

test('the request shows the customer and the visit, and accepting asks first', async t => {
  const s = screen(t);
  const tree = await s.tree();
  const text = words(tree).replace(/\s+/g, ' ');
  for (const part of ['Ahmed Raza', '03001234567', 'Beard Trim', 'Rs. 400', 'Rs. 120', "AT Men's Saloon", 'Korangi']) {
    assert.ok(text.includes(part), part);
  }
  assert.equal(nodes(tree).some(n => n.type === 'TextInput'), false);
  pressText(tree, 'Accept').props.onPress();
  assert.equal(s.alerts[0][0], 'Accept booking?');
  s.alerts[0][2][1].onPress();
  assert.equal(s.run[0][0], 'ACCEPT');
});

test('rejecting opens the reason first and still needs one', async t => {
  const s = screen(t);
  let tree = await s.tree();
  pressText(tree, 'Reject').props.onPress();
  tree = await s.tree();
  pressText(tree, 'Confirm reject').props.onPress();
  assert.equal(s.warned.length, 1);
  assert.equal(s.run.length, 0);
  labelled(tree, /^Rejection reason$/) ?? nodes(tree).find(n => n.type === 'TextInput').props.onChangeText('Busy then');
  tree = await s.tree();
  pressText(tree, 'Confirm reject').props.onPress();
  assert.equal(s.alerts[0][0], 'Reject booking?');
  s.alerts[0][2][1].onPress();
  assert.deepEqual([s.run[0][0], s.run[0][1].reason], ['REJECT', 'Busy then']);
});

test('an answered request offers no buttons', async t => {
  const tree = await screen(t, 'CONFIRMED').tree();
  assert.match(words(tree), /Booking Details[\s\S]*This appointment is confirmed\.[\s\S]*Deposit paid/);
  assert.equal(pressText(tree, 'Accept'), undefined);
});
