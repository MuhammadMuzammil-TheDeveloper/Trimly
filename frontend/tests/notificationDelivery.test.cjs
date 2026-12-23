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
const A = 'a'.repeat(24), B = 'b'.repeat(24), bookingId = '1'.repeat(24), id = '2'.repeat(24);
const row = { _id: id, userId: A, type: 'RESCHEDULE_REQUESTED', bookingId, sentAt: '2026-12-18T02:00:00Z' };
const later = { ...row, sentAt: '2026-12-18T02:15:00Z', message: 'New time' };
const { routeOrInbox } = loader()('utils/noticeRoute');
const session = () => require('zustand').create(() => ({
  user: { id: A, roles: ['CUSTOMER'] }, isAuthenticated: true, token: 'test',
}));
const customer = data => routeOrInbox(data, ['CUSTOMER'], A);
const deferred = () => {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { resolve, promise };
};

test('an addressed customer event forwards identifiers only', () => {
  const route = customer({ ...row, appointmentCode: 'hidden', data: { rebook: { secret: true } } });
  assert.equal(route[0], 'Customer');
  assert.deepEqual(route[1].params, { appointment: { bookingId, account: A, notificationId: id, sentAt: new Date(row.sentAt).toISOString() } });
});
test('an account mismatch or conflicting nested recipient never opens a route', () => {
  assert.equal(customer({ ...row, recipientId: B }), null);
  assert.equal(customer({ ...row, data: { userId: B } }), null);
  assert.equal(customer({ ...row, recipientRole: 'BARBER' }), null);
});
test('ambiguous accounts open only the active inbox', () => {
  const route = routeOrInbox(row, ['CUSTOMER', 'BARBER'], A, { currentRole: 'BARBER' });
  assert.equal(route[0], 'Barber');
  assert.equal(route[1].screen, 'Notifications');
  assert.equal(route[1].params, undefined);
});
test('owners use the shared inbox without navigating to an operating branch', () => {
  assert.equal(routeOrInbox(row, ['SALON_OWNER'], A)[1].screen, 'Notifications');
});
test('synthetic queue ids, break ids and malformed appointments are inbox-only', () => {
  for (const type of ['BREAK_OVER', 'QUEUE_EXPIRED', 'QUEUE_SLOT_TAKEN', 'UNKNOWN']) {
    assert.equal(customer({ ...row, type })[1].params, undefined);
  }
  assert.equal(customer({ ...row, bookingId: 'invalid' })[1].params, undefined);
  assert.equal(customer({ ...row, queueId: bookingId })[1].params, undefined);
  assert.equal(customer({ ...row, type: 'QUEUE_PROMOTED', queueId: id })[1].params.appointment.bookingId, bookingId);
});
test('barber requests open the request screen, other events stay in the inbox', () => {
  const open = type => routeOrInbox({ ...row, type }, ['BARBER'], A)[1];
  assert.equal(open('BOOKING_REQUEST').screen, 'BookingRequestDetails');
  assert.equal(open('OFF_PEAK_REQUEST').screen, 'BookingRequestDetails');
  assert.equal(open('RESCHEDULE_ACCEPTED').screen, 'Notifications');
});

function harness(overrides = {}) {
  const auth = session();
  const service = { getUnreadCount: async () => ({ data: { unreadCount: 1 } }), ...overrides };
  const store = loader({ './useAuthStore': auth, '../services/notificationService': service })('store/useNotificationStore').default;
  return { auth, store, state: store.getState };
}
test('a repeated reschedule becomes unread and moves up once', async () => {
  const { store, state } = harness();
  store.setState({ notifications: [{ ...row, _id: bookingId }, { ...row, isRead: true }], totalNotifications: 2 });
  state().addNotification(later);
  state().addNotification(row);
  state().addNotification(later);
  state().addNotification({ ...later, userId: B, _id: B });
  await tick();
  assert.equal(state().totalNotifications, 2);
  assert.equal(state().notifications.length, 2);
  assert.equal(state().notifications[0].message, 'New time');
  assert.equal(state().unreadCount, 1);
});
test('a stale list cannot erase a later socket event', async () => {
  const req = deferred();
  const { state } = harness({ getNotifications: () => req.promise });
  const loading = state().fetchNotifications();
  state().addNotification(later);
  req.resolve({ data: { notifications: [row] } });
  await loading;
  assert.equal(state().notifications[0].sentAt, later.sentAt);
});
test('account switch drops the old badge and a late list response', async () => {
  const req = deferred();
  const { state, auth } = harness({ getNotifications: () => req.promise });
  const loading = state().fetchNotifications();
  state().addNotification(later);
  auth.setState({ user: { _id: B } });
  req.resolve({ data: { notifications: [row] } });
  await loading;
  assert.deepEqual(state().notifications, []);
  assert.equal(state().unreadCount, 0);
});
test('a mismatched read response leaves the original unread', async () => {
  const { state } = harness({ markAsRead: async () => ({ success: true, data: { ...row, isRead: true, _id: B } }) });
  state().addNotification({ ...row, isRead: false });
  assert.equal((await state().markAsRead(id)).success, false);
  assert.equal(state().notifications[0].isRead, false);
});
test('an old read response cannot mark a later proposal as read', async () => {
  const req = deferred();
  const { state } = harness({ markAsRead: () => req.promise });
  state().addNotification(row);
  const marking = state().markAsRead(id);
  state().addNotification({ ...later, isRead: false });
  req.resolve({ success: true, data: { ...row, isRead: true } });
  await marking;
  assert.equal(state().notifications[0].isRead, false);
});

function mountPush() {
  const auth = session();
  const routes = [], events = {};
  let ready = false, cleanup;
  const hook = loader({
    react: { useRef: value => ({ current: value }), useEffect: fn => { cleanup = fn(); } },
    'expo-notifications': { getLastNotificationResponse: () => null },
    '../navigation/navigationRef': {
      isReady: () => ready, getRootState: () => ({ routeNames: ['Customer', 'Owner'], routes: [{ name: 'Customer' }] }),
      addListener: (event, fn) => { events[event] = fn; return () => {}; },
      navigate: (...args) => routes.push(args),
    },
    '../services/pushNotificationService': {
      addNotificationResponseListener: f => { events.tap = f; },
      addNotificationReceivedListener: f => { events.foreground = f; },
    },
    '../store/useAuthStore': auth,
    '../store/useNotificationStore': { getState: () => ({ fetchUnreadCount() {} }) },
  })('hooks/usePushNotificationHandler').default;
  hook();
  return { auth, routes, cleanup, ready: () => { ready = true; events.ready(); },
    foreground: events.foreground,
    tap: data => events.tap({ notification: { request: { identifier: 'same', content: { data: { ...data, notificationId: id } } } } }) };
}
test('cold tap waits for navigation, duplicates collapse, later delivery with same id still opens', () => {
  const h = mountPush();
  h.tap(row);
  assert.equal(h.routes.length, 0);
  h.ready();
  h.tap(row);
  h.foreground();
  assert.equal(h.routes.length, 1);
  h.tap(later);
  assert.equal(h.routes.length, 2);
  h.cleanup();
});
test('account change discards a waiting tap', () => {
  const h = mountPush();
  h.tap(row);
  h.auth.setState({ user: { id: B, roles: ['CUSTOMER'] } });
  h.ready();
  assert.equal(h.routes.length, 0);
  h.cleanup();
});
test('one socket retains its listeners and reconnects using the refreshed JWT', () => {
  let options;
  const socket = { on() {}, connect() {}, disconnect() {} };
  const service = loader({
    'socket.io-client': { io: (_, opts) => { options = opts; return socket; } },
    '../constants/config': { API_CONFIG: {} },
  })('services/barberSocket');
  assert.equal(service.connectBarberSocket('first'), socket);
  const auth = options.auth;
  assert.equal(service.connectBarberSocket('second'), socket);
  auth(data => assert.equal(data.token, 'second'));
  service.disconnectBarberSocket();
  auth(data => assert.equal(data.token, null));
});
function registration(registerPushToken, registerForPushNotifications) {
  const saved = new Map();
  const removed = [];
  const store = loader({
    'expo-secure-store': {
      setItemAsync: async (key, value) => saved.set(key, value),
      getItemAsync: async key => saved.get(key),
      deleteItemAsync: async key => saved.delete(key),
    },
    'react-native': { Platform: { OS: 'android' } },
    '../services/authService': {
      login: async () => ({ user: { _id: A }, tokens: { accessToken: 'jwt', refreshToken: 'refresh' } }),
      logout: async () => {},
    },
    '../services/barberSocket': { connectBarberSocket() {}, disconnectBarberSocket() {} },
    '../services/customerProfileService': {},
    '../services/api': { setAuthRefreshHandlers() {} },
    '../services/notificationService': { registerPushToken, removePushToken: async t => removed.push(t) },
    '../services/pushNotificationService': { registerForPushNotifications },
  })('store/useAuthStore').default;
  return { saved, removed, state: store.getState };
}
test('device registration saves only confirmed tokens and logout removes the same address', async () => {
  const h = registration(async () => ({ success: true }), async () => ({ success: true, token: 'device' }));
  await h.state().login();
  await tick();
  assert.equal(h.saved.get('expoPushToken'), 'device');
  await h.state().logout();
  assert.deepEqual(h.removed, ['device']);
  assert.equal(h.saved.has('expoPushToken'), false);
});
test('registration finishing during logout cannot leave a token in local storage', async () => {
  const req = deferred();
  const h = registration(() => req.promise, async () => ({ success: true, token: 'device' }));
  await h.state().login();
  await tick();
  const logout = h.state().logout();
  req.resolve({ success: true });
  await logout;
  assert.deepEqual(h.removed, ['device']);
  assert.equal(h.saved.has('expoPushToken'), false);
});
test('a permission dialog finishing after logout sends nothing', async () => {
  const req = deferred();
  let writes = 0;
  const h = registration(async () => { writes++; }, () => req.promise);
  await h.state().login();
  await h.state().logout();
  req.resolve({ success: true, token: 'device' });
  await tick();
  assert.equal(writes, 0);
});

test('legacy pushes without a recipient stay in the inbox', () => {
  const h = mountPush();
  h.ready();
  h.tap({ ...row, userId: undefined });
  assert.equal(h.routes[0][1].screen, 'Notifications');
  assert.equal(h.routes[0][1].params, undefined);
  h.cleanup();
});
test('an owner without an operating stack remains on the owner gate', () => {
  const h = mountPush();
  h.auth.setState({ user: { id: A, roles: ['SALON_OWNER'] } });
  h.ready();
  h.tap(row);
  assert.deepEqual(h.routes, [['Owner']]);
  h.cleanup();
});
test('a read-all acknowledgement from a previous account cannot clear new items', async () => {
  const req = deferred();
  const { auth, state } = harness({ markAllAsRead: () => req.promise });
  const pending = state().markAllAsRead();
  auth.setState({ user: { _id: B } });
  state().addNotification({ ...later, userId: B, isRead: false });
  req.resolve({ success: true });
  await pending;
  assert.equal(state().notifications[0].isRead, false);
});

// Phase 9 and 10. Exercise the real API wrappers with a controlled transport.
const always = () => true;
const future = '2099-12-18T08:00:00Z';
const past = '2020-01-12';
const pendingPayment = { _id: bookingId, statusId: { name: 'PENDING_CUSTOMER' },
  depositAmount: 150, holdExpiresAt: future };
const proposal = { _id: bookingId, statusId: { name: 'PENDING_CUSTOMER_RESCHEDULE' },
  rescheduleProposedDate: '2099-12-19T00:00:00Z', rescheduleReason: 'Late opening',
  proposal: { newStartTime: '12:00', newEndTime: '12:45', expiresAt: future } };
const paidResponse = { bookingId, status: 'CONFIRMED', amountPaid: 150, paymentId: id };
const accepted = { bookingId, status: 'CONFIRMED', date: '2099-12-19', startTime: '12:00', endTime: '12:45' };

function actionHarness(initial, reply, role = 'CUSTOMER') {
  const auth = { token: 'demo', isAuthenticated: true, user: { id: A, roles: [role] } };
  const writes = [];
  const reads = [];
  const state = { initial, reply, auth, writes, reads, success: true };
  const api = {
    get: async (url, config) => {
      reads.push(url);
      assert.equal(config.headers.Authorization, 'Bearer demo');
      state.afterRead?.();
      return { data: { success: true, data: state.initial } };
    },
    patch: async (url, body, config) => {
      assert.equal(config.headers.Authorization, 'Bearer demo');
      writes.push({ url, body });
      state.afterWrite?.();
      return { data: { success: state.success, data: state.reply } };
    },
  };
  const actions = loader({ 'services/api': api, 'store/useAuthStore': { getState: () => auth } })('services/appointmentActions');
  return Object.assign(state, actions);
}

for (const type of ['BOOKING_ACCEPTED', 'BOOKING_NO_SHOW', 'BOOKING_COMPLETED', 'RESCHEDULE_REQUESTED']) {
  test(type + ' routes a valid customer to a fresh booking read only', () => {
    const data = { type, recipientId: A, bookingId, appointmentCode: 'secret', reason: 'private' };
    assert.deepEqual(customer(data)[1].params, { appointment: { bookingId, account: A } });
    assert.equal(customer({ ...data, recipientId: B }), null);
    assert.equal(routeOrInbox(data, ['CUSTOMER', 'BARBER'], A)[1].params, undefined);
  });
}

test('only a live regular hold can open payment', () => {
  const h = actionHarness();
  assert.equal(h.paymentOpen(pendingPayment), true);
  for (const patch of [{ isOffPeakBooking: true }, { depositAmount: null }, { depositPaid: true },
    { holdExpiresAt: 'bad' }, { holdExpiresAt: past }, { statusId: { name: 'CONFIRMED' } }]) {
    assert.equal(h.paymentOpen({ ...pendingPayment, ...patch }), false);
  }
});

test('duplicate pay taps make one payment, without any card fields', async () => {
  const h = actionHarness(pendingPayment, paidResponse);
  const go = () => h.customerAction(pendingPayment, A, 'PAY', always);
  const results = await Promise.allSettled([go(), go()]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.deepEqual(h.writes, [{ url: '/api/bookings/' + bookingId + '/pay', body: {} }]);
});

for (const patch of [{ status: 'PENDING_CUSTOMER' }, { bookingId: id }, { amountPaid: 0 }, { paymentId: null }]) {
  test('cannot claim payment with ' + JSON.stringify(patch), async () => {
    const h = actionHarness(pendingPayment, { ...paidResponse, ...patch });
    await assert.rejects(h.customerAction(pendingPayment, A, 'PAY', always));
    assert.equal(h.writes.length, 1);
  });
}

test('changed amount, booking, expired deadline and switched account block payment before a write', async () => {
  for (const change of [{ depositAmount: 170 }, { _id: id }, { holdExpiresAt: past }, { logout: true }]) {
    const h = actionHarness({ ...pendingPayment, ...change }, paidResponse);
    if (change.logout) h.afterRead = () => { h.auth.user.id = B; };
    await assert.rejects(h.customerAction(pendingPayment, A, 'PAY', always));
    assert.equal(h.writes.length, 0);
  }
});

for (const action of ['ACCEPT', 'REJECT']) {
  test('customer ' + action + ' replies once without sending a reason or deposit', async () => {
    const h = actionHarness(proposal, action === 'ACCEPT' ? accepted : { bookingId, status: 'CANCELLED' });
    await h.customerAction(proposal, A, action, always);
    assert.deepEqual(h.writes, [{ url: '/api/bookings/' + bookingId + '/respond-reschedule', body: { action } }]);
  });
}

test('a changed reason, date, deadline or time needs a new decision', async () => {
  for (const change of [{ rescheduleReason: 'Other' }, { rescheduleProposedDate: '2099-12-21' },
    { proposal: { ...proposal.proposal, expiresAt: past } }, { proposal: { ...proposal.proposal, newEndTime: '12:30' } }]) {
    const h = actionHarness({ ...proposal, ...change }, accepted);
    await assert.rejects(h.customerAction(proposal, A, 'ACCEPT', always));
    assert.equal(h.writes.length, 0);
  }
});

test('a different saved time cannot confirm a move', async () => {
  const h = actionHarness(proposal, { ...accepted, startTime: '13:00' });
  await assert.rejects(h.customerAction(proposal, A, 'ACCEPT', always));
  assert.equal(h.writes.length, 1);
});

function barberCase(status, reply, extra) {
  return actionHarness({ bookingId, barberId: A, status, date: past, startTime: '11:00',
    remainingAmount: 350, ...extra }, { bookingId, ...reply }, 'BARBER');
}

for (const paid of [false, true]) {
  test('complete sends explicit customerPaid=' + paid, async () => {
    const h = barberCase('IN_PROGRESS', { status: 'COMPLETED', remainingPaid: paid, remainingAmount: 350 });
    await h.barberAction(bookingId, A, 'COMPLETE', { paid, amount: 350 }, always);
    assert.deepEqual(h.writes, [{ url: '/api/bookings/' + bookingId + '/complete', body: { customerPaid: paid } }]);
  });
}

test('no guessed balance, missing answer or answer for a different barber', async () => {
  for (const change of [{ remainingAmount: 200 }, { remainingAmount: null }, { barberId: B }, { bookingId: id }]) {
    const h = barberCase('IN_PROGRESS', {}, change);
    await assert.rejects(h.barberAction(bookingId, A, 'COMPLETE', { paid: true, amount: 350 }, always));
    assert.equal(h.writes.length, 0);
  }
  const h = barberCase('IN_PROGRESS', {});
  await assert.rejects(h.barberAction(bookingId, A, 'COMPLETE', { amount: 350 }, always));
  assert.equal(h.writes.length, 0);
});

test('the opposite saved payment answer cannot show success', async () => {
  const h = barberCase('IN_PROGRESS', { status: 'COMPLETED', remainingAmount: 350, remainingPaid: false });
  await assert.rejects(h.barberAction(bookingId, A, 'COMPLETE', { paid: true, amount: 350 }, always));
});

test('Karachi time, invalid dates and start presence check', async () => {
  const h = barberCase('CONFIRMED', { status: 'IN_PROGRESS' });
  assert.equal(h.atSalon('2026-12-18', '11:00'), Date.parse('2026-12-18T06:00:00Z'));
  assert.ok(Number.isNaN(h.atSalon('2026-02-30', '01:00')));
  await assert.rejects(h.barberAction(bookingId, A, 'START', false, always));
  await h.barberAction(bookingId, A, 'START', true, always);
  assert.deepEqual(h.writes.map(x => x.body), [{ customerPresent: true }]);
});

test('future appointments cannot start or be marked absent', async () => {
  const h = barberCase('CONFIRMED', {}, { date: '2099-12-01' });
  for (const action of ['START', 'NO_SHOW']) await assert.rejects(h.barberAction(bookingId, A, action, true, always));
  assert.equal(h.writes.length, 0);
});

test('an early start or no-show says when it becomes possible and sends nothing', async () => {
  const h = barberCase('CONFIRMED', {}, { date: '2099-12-01' });
  await assert.rejects(h.barberAction(bookingId, A, 'START', true, always),
    /You can start this service from .*2099.*PKT\./);
  await assert.rejects(h.barberAction(bookingId, A, 'NO_SHOW', null, always),
    /You can mark a no-show from .*2099.*PKT\./);
  assert.equal(h.writes.length, 0);
});

test('no-show needs the saved forfeiture', async () => {
  const h = barberCase('CONFIRMED', { status: 'NO_SHOW', depositForfeited: true });
  await h.barberAction(bookingId, A, 'NO_SHOW', null, always);
  assert.equal(h.writes[0].url, '/api/bookings/' + bookingId + '/no-show');
});

test('barber sends trimmed reason, date and start only', async () => {
  const h = barberCase('CONFIRMED', { status: 'PENDING_CUSTOMER_RESCHEDULE', reason: 'Delay',
    proposed: { date: '2099-12-02', startTime: '14:00', endTime: '14:45' } }, { date: '2099-12-01' });
  const body = { newDate: '2099-12-02', newStartTime: '14:00', reason: 'Delay' };
  for (const reason of [' ', 'ab', 'x'.repeat(501)]) {
    await assert.rejects(h.barberAction(bookingId, A, 'PROPOSE', { ...body, reason }, always));
  }
  await h.barberAction(bookingId, A, 'PROPOSE', { ...body, reason: ' Delay ', endTime: '14:15' }, always);
  assert.deepEqual(h.writes, [{ url: '/api/bookings/' + bookingId + '/barber-reschedule', body }]);
});

test('regular reject reaches the server with the real reason', async () => {
  const h = barberCase('PENDING_BARBER', { status: 'REJECTED' }, { holdExpiresAt: future });
  await h.barberAction(bookingId, A, 'REJECT', { status: 'PENDING_BARBER', reason: ' Break ' }, always);
  assert.deepEqual(h.writes, [{ url: '/api/bookings/' + bookingId + '/reject', body: { reason: 'Break' } }]);
});

for (const changed of [false, true]) {
  test('off-peak message-only response is verified by rereading, saved=' + changed, async () => {
    const status = 'PENDING_BARBER_APPROVAL';
    const h = barberCase(status, {}, { date: '2099-12-01' });
    h.reply = undefined;
    if (changed) h.afterWrite = () => { h.initial.status = 'CONFIRMED'; };
    const result = h.barberAction(bookingId, A, 'ACCEPT', { status }, always);
    if (changed) await result;
    else await assert.rejects(result);
    assert.equal(h.reads.length, 2);
    assert.deepEqual(h.writes, [{ url: '/api/bookings/' + bookingId + '/off-peak-respond', body: { action: 'ACCEPT' } }]);
  });
}

test('closed screens and account changes do not send a decision', async () => {
  const h = barberCase('PENDING_BARBER', {}, { holdExpiresAt: future });
  const input = { status: 'PENDING_BARBER' };
  await assert.rejects(h.barberAction(bookingId, A, 'ACCEPT', input, () => false));
  h.afterRead = () => { h.auth.user.id = B; };
  await assert.rejects(h.barberAction(bookingId, A, 'ACCEPT', input, always));
  assert.equal(h.writes.length, 0);
});

test('off-peak cutoff is one hour before the appointment in Karachi', async () => {
  const h = barberCase('PENDING_BARBER_APPROVAL', {});
  assert.equal(h.requestDeadline({ status: 'PENDING_BARBER_APPROVAL', date: '2026-12-18', startTime: '11:00' }),
    Date.parse('2026-12-18T05:00:00Z'));
  await assert.rejects(h.barberAction(bookingId, A, 'REJECT',
    { status: 'PENDING_BARBER_APPROVAL', reason: 'Closed' }, always));
  assert.equal(h.writes.length, 0);
});

test('regular acceptance follows the hold, never the off-peak action', async () => {
  const status = 'PENDING_BARBER';
  const h = barberCase(status, { status: 'PENDING_CUSTOMER' }, { holdExpiresAt: future });
  await h.barberAction(bookingId, A, 'ACCEPT', { status }, always);
  assert.deepEqual(h.writes, [{ url: '/api/bookings/' + bookingId + '/accept', body: {} }]);
  h.initial.holdExpiresAt = null;
  await assert.rejects(h.barberAction(bookingId, A, 'ACCEPT', { status }, always));
  assert.equal(h.writes.length, 1);
});

test('the ten-minute grace period includes the exact allowed time', async () => {
  const h = barberCase('CONFIRMED', { status: 'NO_SHOW', depositForfeited: true });
  const boundary = h.atSalon(past, '11:00') + 600000;
  const original = Date.now;
  try {
    Date.now = () => boundary - 1;
    await assert.rejects(h.barberAction(bookingId, A, 'NO_SHOW', null, always));
    assert.equal(h.writes.length, 0);
    Date.now = () => boundary;
    await h.barberAction(bookingId, A, 'NO_SHOW', null, always);
    assert.equal(h.writes.length, 1);
  } finally {
    Date.now = original;
  }
});

test('a failed payment envelope and a lost response never auto-replay', async () => {
  for (const lost of [false, true]) {
    const h = actionHarness(pendingPayment, paidResponse);
    h.success = 'true';
    if (lost) h.afterWrite = () => { throw new Error('offline'); };
    await assert.rejects(h.customerAction(pendingPayment, A, 'PAY', always));
    assert.equal(h.writes.length, 1);
  }
});
