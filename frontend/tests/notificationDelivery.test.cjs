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
  assert.equal(open('OFF_PEAK_REQUEST').screen, 'Notifications');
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
