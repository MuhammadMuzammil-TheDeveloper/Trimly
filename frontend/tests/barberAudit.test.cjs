const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const babel = require('@babel/core');

const SRC = path.join(__dirname, '..', 'src');

function loader(mocks = {}) {
  const cache = new Map();
  const load = file => {
    if (cache.has(file)) return cache.get(file).exports;
    const { code } = babel.transformSync(fs.readFileSync(file, 'utf8'), {
      babelrc: false, configFile: false, filename: file,
      plugins: [
        [require.resolve('@babel/plugin-transform-react-jsx'), { runtime: 'classic' }],
        require.resolve('@babel/plugin-transform-modules-commonjs'),
      ],
    });
    const module = { exports: {} };
    cache.set(file, module);
    const need = spec => {
      if (spec in mocks) return mocks[spec];
      if (!spec.startsWith('.')) return require(spec);
      const target = path.join(path.dirname(file), spec) + '.js';
      const key = path.relative(SRC, target).split(path.sep).join('/').replace(/\.js$/, '');
      return key in mocks ? mocks[key] : load(target);
    };
    new Function('require', 'module', 'exports', code)(need, module, module.exports);
    return module.exports;
  };
  return name => load(path.join(SRC, name + '.js'));
}

const tick = () => new Promise(resolve => setImmediate(resolve));
const nodes = node => (Array.isArray(node) ? node.flatMap(nodes)
  : node && typeof node === 'object' ? [node, ...nodes(node.props?.children)] : []);
const words = node => (typeof node === 'string' ? node
  : Array.isArray(node) ? node.map(words).join('') : words(node?.props?.children ?? ''));
const native = {
  View: 'View', Text: 'Text', ScrollView: 'ScrollView', ActivityIndicator: 'ActivityIndicator',
  Pressable: 'Pressable', TouchableOpacity: 'Pressable', StatusBar: 'StatusBar',
  StyleSheet: { create: value => value }, Alert: { alert: () => {} },
};

const mocks = {
  '@expo/vector-icons': { Ionicons: 'Icon' },
  'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0 }), SafeAreaView: 'SafeAreaView' },
  'navigation/navigationRef': { navigate() {} },
};

// ---------- barber notice routes ----------
const id = 'a'.repeat(24);
const row = type => ({ _id: 'c'.repeat(24), userId: 'me', type, bookingId: id, sentAt: '2026-12-18T02:00:00Z' });
const { routeOrInbox } = loader(mocks)('utils/noticeRoute');

test('a barber opens the appointment for a cancel, a new assignment or a salon cancel', () => {
  for (const type of ['BOOKING_REQUEST', 'OFF_PEAK_REQUEST', 'BOOKING_CANCELLED', 'BOOKING_ASSIGNED', 'BOOKING_CANCELLED_BY_SALON', 'BOOKING_CONFIRMED']) {
    const route = routeOrInbox(row(type), ['BARBER'], 'me');
    assert.equal(route[1].screen, 'BookingRequestDetails', type);
    assert.equal(route[1].params.bookingId, id);
  }
});

test('a booking moved to another barber stays in the inbox because this barber can no longer read it', () => {
  for (const type of ['BOOKING_REASSIGNED', 'RESCHEDULE_ACCEPTED', 'RESCHEDULE_EXPIRED', 'UNKNOWN']) {
    assert.equal(routeOrInbox(row(type), ['BARBER'], 'me')[1].screen, 'Notifications', type);
  }
});

test('an invalid booking id or another account never opens an appointment', () => {
  assert.equal(routeOrInbox({ ...row('BOOKING_CANCELLED'), bookingId: 'bad' }, ['BARBER'], 'me')[1].screen, 'Notifications');
  assert.equal(routeOrInbox({ ...row('BOOKING_CANCELLED'), userId: 'other' }, ['BARBER'], 'me'), null);
});

// ---------- live refresh ----------
const settled = () => new Promise(resolve => setTimeout(resolve, 400));
function toast() {
  const handlers = {};
  const socket = { on: (name, fn) => { handlers[name] = fn; }, off: name => { delete handlers[name]; } };
  const calls = [];
  const react = {
    __esModule: true,
    createElement: () => null,
    useRef: initial => ({ current: initial }),
    useState: initial => [initial, () => {}],
    useEffect: fn => { stop = fn(); },
  };
  let stop;
  react.default = react;
  const timers = global.setInterval;
  global.setInterval = () => 0;
  const store = name => ({ getState: () => ({
    fetchAppointments: () => calls.push(name + ':appointments'),
    fetchDashboard: () => calls.push(name + ':dashboard'),
    fetchDailyTimeline: () => calls.push(name + ':timeline'),
  }) });
  try {
    const load = loader({ ...mocks, react, 'react-native': native,
      'services/barberSocket': { getBarberSocket: () => socket },
      'store/useBarberAppointmentsStore': store('list'), 'store/useBarberStore': store('barber') });
    load('components/Barber/BookingStatusToast').default();
  } finally { global.setInterval = timers; }
  return { handlers, calls, unmount: () => stop() };
}

test('a status change refreshes the list, the dashboard and the hourly timeline', async () => {
  const t = toast();
  t.handlers['booking:status-changed']({ bookingId: id, status: 'CANCELLED' });
  await settled();
  assert.deepEqual(t.calls.sort(), ['barber:dashboard', 'barber:timeline', 'list:appointments']);
});

test('substitution and salon cancel notices refresh every barber view', async () => {
  for (const type of ['BOOKING_ASSIGNED', 'BOOKING_REASSIGNED', 'BOOKING_CANCELLED_BY_SALON', 'BOOKING_CANCELLED']) {
    const t = toast();
    t.handlers.new_notification({ success: true, data: { type, bookingId: id } });
    await settled();
    assert.deepEqual(t.calls.sort(), ['barber:dashboard', 'barber:timeline', 'list:appointments'], type);
  }
});

test('unrelated notices do not refresh the barber views', async () => {
  const t = toast();
  t.handlers.new_notification({ success: true, data: { type: 'BREAK_OVER', bookingId: id } });
  await settled();
  assert.deepEqual(t.calls, []);
});

test('one change sent as a notice and a status event refreshes once', async () => {
  const t = toast();
  t.handlers.new_notification({ success: true, data: { type: 'BOOKING_CANCELLED', bookingId: id } });
  t.handlers['booking:status-changed']({ bookingId: id, status: 'CANCELLED', type: 'BOOKING_CANCELLED' });
  t.handlers.new_notification({ success: true, data: { type: 'BOOKING_ASSIGNED', bookingId: 'b'.repeat(24) } });
  await settled();
  assert.equal(t.calls.length, 3);
  t.handlers.new_notification({ success: true, data: { type: 'BOOKING_CANCELLED', bookingId: id } });
  await settled();
  assert.equal(t.calls.length, 6, 'a later change refreshes again');
});

test('leaving the barber app cancels a waiting refresh', async () => {
  const t = toast();
  t.handlers.new_notification({ success: true, data: { type: 'BOOKING_CANCELLED', bookingId: id } });
  t.unmount();
  await settled();
  assert.deepEqual(t.calls, []);
});

// ---------- appointment times ----------
function actions(row, reply) {
  const auth = { token: 'demo', isAuthenticated: true, user: { id: 'me', roles: ['BARBER'] } };
  const writes = [];
  const api = {
    get: async () => ({ data: { success: true, data: { bookingId: id, barberId: 'me', status: 'CONFIRMED', ...row } } }),
    patch: async (url, body) => { writes.push([url.split('/').pop(), body]); return { data: { success: true, data: { bookingId: id, ...reply } } }; },
  };
  const { barberAction } = loader({ ...mocks, 'services/api': api, 'store/useAuthStore': { getState: () => auth } })('services/appointmentActions');
  return { writes, run: (action, input) => barberAction(id, 'me', action, input, () => true) };
}
async function at(now, run) {
  const real = Date.now;
  Date.now = () => now;
  try { return await run(); } finally { Date.now = real; }
}
const START = Date.parse('2026-12-18T11:00:00+05:00');
const ACTS = [['START', true, START, { status: 'IN_PROGRESS' }, /You can start this service from .*11:00:00.*PKT/],
  ['NO_SHOW', null, START + 600000, { status: 'NO_SHOW', depositForfeited: true }, /You can mark a no-show from .*11:10:00.*PKT/]];

for (const [action, input, allowed, reply, early] of ACTS) {
  for (const [name, row] of [['missing date', { startTime: '11:00' }], ['null date', { date: null, startTime: '11:00' }],
    ['impossible date', { date: '2026-02-30', startTime: '11:00' }], ['text date', { date: 'soon', startTime: '11:00' }],
    ['missing start time', { date: '2026-12-18' }], ['null start time', { date: '2026-12-18', startTime: null }],
    ['invalid hour', { date: '2026-12-18', startTime: '25:00' }], ['invalid minute', { date: '2026-12-18', startTime: '11:60' }],
    ['short time', { date: '2026-12-18', startTime: '9:00' }]]) {
    test(action + ' with ' + name + ' sends nothing', async () => {
      const h = actions(row, reply);
      await assert.rejects(h.run(action, input), error => !/Invalid Date|NaN/.test(error.message));
      assert.deepEqual(h.writes, []);
    });
  }
  test(action + ' is refused one millisecond early and allowed at and after the exact time', async () => {
    const row = { date: '2026-12-18', startTime: '11:00' };
    const before = actions(row, reply);
    await assert.rejects(at(allowed - 1, () => before.run(action, input)), early);
    assert.deepEqual(before.writes, []);
    for (const now of [allowed, allowed + 1, allowed + 3600000]) {
      const h = actions(row, reply);
      await at(now, () => h.run(action, input));
      assert.equal(h.writes.length, 1);
    }
  });
}

test('a proposal at exactly one hour is sent for a regular booking', async () => {
  const row = { date: '2026-12-18', startTime: '11:00' };
  const input = { newDate: '2026-12-19', newStartTime: '12:00', reason: 'Late opening' };
  const reply = { status: 'PENDING_CUSTOMER_RESCHEDULE', reason: 'Late opening',
    proposed: { date: '2026-12-19', startTime: '12:00', endTime: '12:45' } };
  const exact = actions(row, reply);
  await at(START - 3600000, () => exact.run('PROPOSE', input));
  assert.equal(exact.writes.length, 1);
  const late = actions(row, reply);
  await assert.rejects(at(START - 3600000 + 1, () => late.run('PROPOSE', input)));
  assert.deepEqual(late.writes, []);
});

test('an off-peak proposal needs 65 minutes, a regular one 60, at the exact boundary', async () => {
  const input = { newDate: '2026-12-19', newStartTime: '12:00', reason: 'Late opening' };
  const reply = { status: 'PENDING_CUSTOMER_RESCHEDULE', reason: 'Late opening',
    proposed: { date: '2026-12-19', startTime: '12:00', endTime: '12:45' } };
  for (const [offPeak, minutes] of [[false, 60], [true, 65]]) {
    const row = { date: '2026-12-18', startTime: '11:00', isOffPeakBooking: offPeak };
    const exact = actions(row, reply);
    await at(START - minutes * 60000, () => exact.run('PROPOSE', input));
    assert.equal(exact.writes.length, 1, 'exactly ' + minutes + ' minutes');
    const inside = actions(row, reply);
    await assert.rejects(at(START - minutes * 60000 + 1, () => inside.run('PROPOSE', input)));
    assert.deepEqual(inside.writes, [], 'one millisecond inside ' + minutes);
  }
  // 62 minutes: fine for a regular booking, too late for an off-peak one.
  const regular = actions({ date: '2026-12-18', startTime: '11:00' }, reply);
  await at(START - 62 * 60000, () => regular.run('PROPOSE', input));
  assert.equal(regular.writes.length, 1);
  const offPeak = actions({ date: '2026-12-18', startTime: '11:00', isOffPeakBooking: true }, reply);
  await assert.rejects(at(START - 62 * 60000, () => offPeak.run('PROPOSE', input)));
  assert.deepEqual(offPeak.writes, []);
});

test('the new time is checked against 60 minutes whatever the booking type', async () => {
  const reply = { status: 'PENDING_CUSTOMER_RESCHEDULE', reason: 'Late opening',
    proposed: { date: '2026-12-18', startTime: '13:00', endTime: '13:45' } };
  // Original appointment far away, new time exactly 60 minutes from now is allowed, 59 is not.
  const row = { date: '2026-12-19', startTime: '18:00', isOffPeakBooking: true };
  const now = Date.parse('2026-12-18T12:00:00+05:00');
  const input = minutes => ({ newDate: '2026-12-18', newStartTime: minutes === 60 ? '13:00' : '12:59', reason: 'Late opening' });
  const ok = actions(row, reply);
  await at(now, () => ok.run('PROPOSE', input(60)));
  assert.equal(ok.writes.length, 1);
  const soon = actions(row, reply);
  await assert.rejects(at(now, () => soon.run('PROPOSE', input(59))));
  assert.deepEqual(soon.writes, []);
});

test('the shared rule reads the Karachi start and the booking type', () => {
  const { canReschedule, newTimeAllowed, rescheduleCutoffMinutes, actionError } = loader({ 'services/api': {}, 'services/BarberService': {}, 'services/bookingService': {}, 'store/useAuthStore': { getState: () => ({}) } })('services/appointmentActions');
  assert.equal(rescheduleCutoffMinutes({ isOffPeakBooking: true }), 65);
  assert.equal(rescheduleCutoffMinutes({ isOffPeakBooking: false }), 60);
  assert.equal(rescheduleCutoffMinutes({}), 60);
  assert.equal(rescheduleCutoffMinutes({ isOffPeakBooking: 'true' }), 60);
  const row = { date: '2026-12-18', startTime: '11:00' };
  assert.equal(canReschedule(row, START - 3600000), true);
  assert.equal(canReschedule(row, START - 3600000 + 1), false);
  assert.equal(canReschedule({ ...row, isOffPeakBooking: true }, START - 65 * 60000), true);
  assert.equal(canReschedule({ ...row, isOffPeakBooking: true }, START - 65 * 60000 + 1), false);
  assert.equal(canReschedule({ date: 'soon', startTime: '11:00' }, 0), false);
  assert.equal(newTimeAllowed('2026-12-18', '11:00', START - 3600000), true);
  assert.equal(newTimeAllowed('2026-12-18', '11:00', START - 3600000 + 1), false);
  assert.equal(newTimeAllowed('2026-12-18', 'bad', 0), false);
  const refusal = details => ({ response: { status: 400, data: { success: false, message: 'x',
    error: { code: 'TOO_LATE_TO_RESCHEDULE', message: 'x', details } } } });
  assert.match(actionError(refusal({ cutoffMinutes: 65, isOffPeakBooking: true })), /at least 65 minutes/);
  assert.match(actionError(refusal({ cutoffMinutes: 60, isOffPeakBooking: false })), /at least 60 minutes/);
  assert.match(actionError(refusal(undefined)), /at least 60 minutes/);
});

// ---------- dashboard reads ----------
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
function dashboard() {
  let state = { token: 'tokA', isAuthenticated: true, user: { _id: 'A' } };
  const listeners = [];
  const auth = Object.assign(select => select(state), { getState: () => state, subscribe: fn => { listeners.push(fn); return () => {}; } });
  const sign = next => { const previous = state; state = { ...state, ...next }; listeners.forEach(fn => fn(state, previous)); };
  const zustand = { create: make => { let value; const get = () => value;
    const set = next => { value = { ...value, ...(typeof next === 'function' ? next(value) : next) }; };
    value = make(set, get); return Object.assign(() => value, { getState: get, setState: set }); } };
  const reads = [], timelines = [];
  const service = { getTodayAppointments: token => { const read = { ...deferred(), token }; reads.push(read); return read.promise; },
    getDailyTimeline: () => { const read = deferred(); timelines.push(read); return read.promise; } };
  const load = loader({ ...mocks, zustand, 'store/useAuthStore': { __esModule: true, default: auth },
    'services/BarberService': { __esModule: true, default: service } });
  const store = load('store/useBarberStore').default;
  return { s: store.getState, store, load, sign, reads, timelines };
}
const today = (...ids) => ({ data: { date: '2026-12-18', appointments: ids.map(_id => ({ _id, startTime: '10:00', endTime: '10:30',
  statusId: { name: 'COMPLETED' }, totalAmount: 500, riskScore: 52, riskLevel: 'HIGH', riskFactors: { noShows: 4 } })) } });
const shown = h => h.s().appointments.map(a => a._id);

test('an older dashboard reply never replaces a newer one, and loading ends with the newest', async () => {
  const h = dashboard();
  const first = h.s().fetchDashboard();
  const second = h.s().fetchDashboard();
  h.reads[0].resolve(today('old'));
  assert.equal((await first).success, false);
  assert.deepEqual(shown(h), []);
  assert.equal(h.s().dashboardLoading, true, 'the newest read is still running');
  h.reads[1].resolve(today('new'));
  assert.equal((await second).success, true);
  assert.deepEqual(shown(h), ['new']);
  assert.equal(h.s().dashboardLoading, false);
});

test('dashboard replies in reversed order keep the newest, also when the older one fails', async () => {
  for (const fail of [false, true]) {
    const h = dashboard();
    const first = h.s().fetchDashboard();
    const second = h.s().fetchDashboard();
    h.reads[1].resolve(today('new'));
    await second;
    if (fail) h.reads[0].reject(new Error('timeout')); else h.reads[0].resolve(today('old'));
    assert.equal((await first).success, false);
    assert.deepEqual(shown(h), ['new']);
    assert.equal(h.s().stats.total, 1);
    assert.equal(h.s().dashboardLoading, false);
  }
});

test('logout clears the dashboard and a late reply stays out', async () => {
  const h = dashboard();
  const loaded = h.s().fetchDashboard();
  h.reads[0].resolve(today('a1'));
  await loaded;
  assert.equal(h.s().stats.total, 1);
  assert.equal(h.s().appointments[0].riskScore, 52, 'the P4-38 risk is kept');
  const late = h.s().fetchDashboard();
  h.sign({ token: null, user: null, isAuthenticated: false });
  assert.deepEqual(shown(h), []);
  assert.equal(h.s().stats.total, 0);
  assert.equal(h.s().dashboardLoading, false);
  h.reads[1].resolve(today('a1'));
  await late;
  assert.deepEqual(shown(h), []);
});

test('another barber never sees the previous dashboard, even after switching back', async () => {
  const h = dashboard();
  const a = h.s().fetchDashboard();
  h.store.setState({ incomingBookingRequest: { bookingId: 'a1' }, breakLoading: true });
  const timeline = h.s().fetchDailyTimeline();
  h.sign({ token: 'tokB', user: { _id: 'B' } });
  assert.equal(h.s().incomingBookingRequest, null);
  assert.equal(h.s().breakLoading, false);
  assert.equal(h.s().timelineLoading, false);
  const b = h.s().fetchDashboard();
  h.reads[0].resolve(today('a1'));
  h.timelines[0].resolve({ data: { timeline: ['A'] } });
  await Promise.all([a, timeline]);
  assert.deepEqual(shown(h), []);
  assert.equal(h.s().dailyTimeline, null);
  assert.equal(h.s().dashboardLoading, true);
  h.reads[1].resolve(today('b1'));
  await b;
  assert.deepEqual(shown(h), ['b1']);

  const g = dashboard();
  const old = g.s().fetchDashboard();
  g.sign({ token: 'tokB', user: { _id: 'B' } });
  g.sign({ token: 'tokA2', user: { _id: 'A' } });
  g.reads[0].resolve(today('a1'));
  assert.equal((await old).success, false);
  assert.deepEqual(shown(g), []);
});

test('the appointments list is cleared for another account and ends a stuck spinner', async () => {
  const h = dashboard();
  const list = h.load('store/useBarberAppointmentsStore').default;
  list.setState({ appointments: [{ _id: 'a1' }], loading: true });
  h.sign({ token: 'tokA2' });
  assert.equal(list.getState().appointments.length, 1);
  h.sign({ token: 'tokB', user: { _id: 'B' } });
  assert.deepEqual(list.getState().appointments, []);
  assert.equal(list.getState().loading, false);
});

test('a token refresh keeps the dashboard and the read in progress', async () => {
  const h = dashboard();
  const first = h.s().fetchDashboard();
  h.reads[0].resolve(today('a1'));
  await first;
  const second = h.s().fetchDashboard();
  h.sign({ token: 'tokA2' });
  assert.deepEqual(shown(h), ['a1']);
  h.reads[1].resolve(today('a1', 'a2'));
  assert.equal((await second).success, true);
  assert.deepEqual(shown(h), ['a1', 'a2']);
  assert.equal(h.s().dashboardLoading, false);
});

test('a failed dashboard read keeps the last list and stops loading', async () => {
  const h = dashboard();
  const read = h.s().fetchDashboard();
  h.reads[0].reject(new Error('offline'));
  assert.deepEqual(await read, { success: false, error: 'offline' });
  assert.equal(h.s().dashboardLoading, false);
});

test('every barber action refreshes the list, the dashboard and the timeline', async () => {
  const calls = [];
  const react = { __esModule: true, useRef: value => ({ current: value }), useState: value => [value, () => {}] };
  react.default = react;
  const store = { getState: () => ({ fetchAppointments: () => calls.push('list'), fetchDashboard: () => calls.push('dashboard'),
    fetchDailyTimeline: () => calls.push('timeline') }) };
  const useBarberAction = loader({ ...mocks, react, 'react-native': native,
    '@react-navigation/native': { useNavigation: () => ({ isFocused: () => true }) },
    'services/appointmentActions': { actionError: () => '', barberAction: async () => ({}) },
    'store/useAuthStore': { getState: () => ({ user: { _id: 'me' } }) },
    'store/useBarberStore': store, 'store/useBarberAppointmentsStore': store })('hooks/useBarberAction').default;
  await useBarberAction(id).run('NO_SHOW', null, () => {});
  assert.deepEqual(calls.sort(), ['dashboard', 'list', 'timeline']);
});

test('a cancelled booking makes no promise about the slot', () => {
  const source = fs.readFileSync(path.join(SRC, 'screens/Barber/BookingRequestDetailsScreen.js'), 'utf8');
  assert.match(source, /CANCELLED: 'This booking was cancelled\.'/);
  assert.doesNotMatch(source, /slot is free/);
});
