const test = require('node:test');
const assert = require('node:assert/strict');
const { loader, settle, hookRuntime, pressText } = require('./support/ui.cjs');

const at = seconds => new Date(Date.now() + seconds * 1000).toISOString();
const row = (id, seconds) => ({ bookingId: id, holdExpiresAt: at(seconds) });

function store(reply) {
  const session = { token: 't', user: { _id: 'b1' } };
  const load = loader({
    'store/useAuthStore': { __esModule: true, default: { getState: () => session, subscribe: () => () => {} } },
    'services/BarberService': { __esModule: true, default: { getPendingRequests: reply } },
    zustand: require('zustand'),
  });
  return { s: load('store/useBarberStore').default, session };
}

test('the request ending soonest is shown first and the next one takes its place', () => {
  const { s } = store();
  s.getState().setIncomingBookingRequest(row('a', 100));
  s.getState().setIncomingBookingRequest(row('b', 50));
  s.getState().setIncomingBookingRequest(row('b', 50));
  assert.equal(s.getState().incomingBookingRequest.bookingId, 'b');
  assert.equal(s.getState().waitingRequests.length, 1);
  s.getState().clearIncomingBookingRequest('b');
  assert.equal(s.getState().incomingBookingRequest.bookingId, 'a');
  s.getState().clearIncomingBookingRequest();
  assert.equal(s.getState().incomingBookingRequest, null);
});

test('missed requests are read from the server, keeping one that arrives meanwhile', async () => {
  let release;
  const { s } = store(() => new Promise(resolve => { release = resolve; }));
  s.getState().setIncomingBookingRequest(row('old', 90));
  const reading = s.getState().fetchPendingRequests();
  s.getState().setIncomingBookingRequest(row('live', 110));
  release({ success: true, data: { requests: [row('missed', 40)] } });
  await reading;
  assert.deepEqual([s.getState().incomingBookingRequest, ...s.getState().waitingRequests].map(r => r.bookingId),
    ['missed', 'live']);
});

test('an answer for another account is ignored', async () => {
  let release;
  const { s, session } = store(() => new Promise(resolve => { release = resolve; }));
  const reading = s.getState().fetchPendingRequests();
  session.user = { _id: 'someone-else' };
  release({ success: true, data: { requests: [row('a', 60)] } });
  await reading;
  assert.equal(s.getState().incomingBookingRequest, null);
});

test('rejecting from the sheet needs a reason and a second tap', async () => {
  const h = hookRuntime();
  const load = loader({
    react: h.react,
    'react-native': { View: 'View', Text: 'Text', Pressable: 'Pressable', Image: 'Image', Modal: 'Modal',
      ActivityIndicator: 'ActivityIndicator', StyleSheet: { create: v => v } },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 0 }) },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'constants/bookingTheme': { bk: { c: {}, spacing: {}, radius: {} }, press: s => s },
    'utils/barberText': { t: v => v },
  });
  const Sheet = load('components/Barber/IncomingRequestSheet').default;
  const answers = [];
  const view = h.mount(Sheet, { request: { bookingId: 'a', services: [] }, time: '1:30', waiting: 0, working: '',
    onAccept: () => answers.push('accept'), onReject: reason => answers.push(reason), onLater() {}, onDetails() {} });
  let tree = await settle(view);
  pressText(tree, 'Reject').props.onPress();
  tree = await settle(view);
  assert.deepEqual(answers, []);
  assert.equal(pressText(tree, 'Reject request').props.disabled, true);
  pressText(tree, 'My shift is ending').props.onPress();
  pressText(await settle(view), 'Reject request').props.onPress();
  assert.deepEqual(answers, ['My shift is ending']);
});

test('a build without the sound module only vibrates and never loads it', async () => {
  const h = hookRuntime();
  const buzz = [];
  const load = loader({
    react: h.react,
    'react-native': { Vibration: { vibrate: () => buzz.push('on'), cancel: () => buzz.push('off') } },
    expo: { requireOptionalNativeModule: () => null },
    'expo-audio': { createAudioPlayer: () => buzz.push('player'), setAudioModeAsync: async () => {} },
  });
  const useRequestAlert = load('hooks/useRequestAlert').default;
  const view = h.mount(function Probe() { useRequestAlert('a'); return null; }, {});
  await settle(view);
  view.unmount();
  assert.deepEqual(buzz, ['on', 'off']);
});
