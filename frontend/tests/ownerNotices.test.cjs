const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const babel = require('@babel/core');
const zustand = require('zustand');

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

function hookRuntime() {
  let current;
  const same = (a, b) => a && b && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
  const slot = () => current.cursor++;
  const memo = (make, deps) => {
    const host = current; const i = slot();
    if (!host.slots[i] || !same(host.slots[i].deps, deps)) host.slots[i] = { deps, value: make() };
    return host.slots[i].value;
  };
  const react = {
    __esModule: true,
    createElement: (type, p, ...children) => ({ type, props: { ...p, children: children.length ? children : p?.children } }),
    useState: initial => {
      const host = current; const i = slot();
      if (!host.slots[i]) host.slots[i] = { value: typeof initial === 'function' ? initial() : initial };
      return [host.slots[i].value, next => {
        host.slots[i].value = typeof next === 'function' ? next(host.slots[i].value) : next;
      }];
    },
    useRef: initial => memo(() => ({ current: initial }), []),
    useMemo: memo,
    useCallback: (fn, deps) => memo(() => fn, deps),
    useEffect: (fn, deps) => {
      const host = current; const i = slot();
      if (!host.slots[i] || !deps || !same(host.slots[i].deps, deps)) {
        host.slots[i]?.cleanup?.();
        host.slots[i] = { deps };
        host.effects.push([host.slots[i], fn]);
      }
    },
  };
  react.default = react;
  const mount = (Component, props) => {
    const host = { slots: [], cursor: 0, effects: [] };
    return {
      render() {
        const outer = current;
        current = host; host.cursor = 0; host.effects = [];
        const tree = Component(props);
        current = outer;
        host.effects.forEach(([record, fn]) => { record.cleanup = fn(); });
        return tree;
      },
      unmount() { host.slots.forEach(record => record?.cleanup?.()); },
    };
  };
  return { react, mount };
}

// Expands the hook-free building blocks so their buttons and text are visible.
const PURE = ['Panel', 'State', 'Button', 'Field'];
function expand(node) {
  if (Array.isArray(node)) return node.map(expand);
  if (!node || typeof node !== 'object') return node;
  if (typeof node.type === 'function' && PURE.includes(node.type.name)) return expand(node.type(node.props));
  return { ...node, props: { ...node.props, children: expand(node.props?.children) } };
}
const pressables = tree => nodes(tree).filter(node => node.type === 'Pressable');
const button = (tree, title) => pressables(tree).find(node => words(node) === title);
const enabled = (tree, title) => { const found = button(tree, title); return !!found && !found.props.disabled; };
const settle = async view => { let tree; for (let i = 0; i < 6; i++) { tree = view.render(); await tick(); } return tree; };

const ID = 'a'.repeat(24), N = 'c'.repeat(24), S1 = '1'.repeat(24), S2 = '2'.repeat(24);
const mocks = { 'navigation/navigationRef': { navigate() {} } };

// ---------- routes ----------
test('a substitute notice sends the owner to the inbox with the booking to find', () => {
  const { routeOrInbox } = loader(mocks)('utils/noticeRoute');
  const route = routeOrInbox({ _id: N, userId: 'me', type: 'SUBSTITUTE_NEEDED', bookingId: ID,
    sentAt: '2026-12-18T02:00:00Z' }, ['SALON_OWNER'], 'me');
  assert.equal(route[0], 'Owner');
  assert.equal(route[1].screen, 'Notifications');
  assert.equal(route[1].params.ownerBooking.bookingId, ID);
  assert.equal(route[1].params.ownerBooking.account, 'me');
});

test('the notice carries its salon from the row or the push data', () => {
  const { routeOrInbox } = loader(mocks)('utils/noticeRoute');
  const base = { _id: N, userId: 'me', type: 'SUBSTITUTE_NEEDED', bookingId: ID, sentAt: '2026-12-18T02:00:00Z' };
  const owner = data => routeOrInbox(data, ['SALON_OWNER'], 'me')[1].params.ownerBooking;
  assert.equal(owner({ ...base, branchId: S1 }).branchId, S1);
  assert.equal(owner({ ...base, data: { branchId: S2 } }).branchId, S2);
  assert.equal(owner({ ...base, branchId: S1, data: { branchId: S1 } }).branchId, S1);
  assert.equal(owner({ ...base, branchId: { _id: S1 } }).branchId, S1);
  // An older notice, a malformed value or two different salons name no salon at all.
  for (const named of [{}, { branchId: 'bad' }, { branchId: 42 }, { branchId: S1, data: { branchId: S2 } }]) {
    assert.equal('branchId' in owner({ ...base, ...named }), false, JSON.stringify(named));
  }
});

test('other owner notices, invalid ids and other accounts stay in the plain inbox', () => {
  const { routeOrInbox } = loader(mocks)('utils/noticeRoute');
  const base = { _id: N, userId: 'me', bookingId: ID };
  for (const type of ['BOOKING_AUTO_CANCELLED', 'UNKNOWN']) {
    assert.equal(routeOrInbox({ ...base, type }, ['SALON_OWNER'], 'me')[1].params, undefined, type);
  }
  assert.equal(routeOrInbox({ ...base, type: 'SUBSTITUTE_NEEDED', bookingId: 'bad' }, ['SALON_OWNER'], 'me')[1].params, undefined);
  assert.equal(routeOrInbox({ ...base, type: 'SUBSTITUTE_NEEDED', userId: 'other' }, ['SALON_OWNER'], 'me'), null);
});

// ---------- finding the salon ----------
function locator(lists, { loaded = true, salons = [{ _id: S1 }, { _id: S2 }], error = '' } = {}) {
  const authStore = zustand.create(() => ({ token: 'tok', isAuthenticated: true, user: { _id: 'me', roles: ['SALON_OWNER'] } }));
  const auth = { set: next => authStore.setState(next) };
  const salonState = { loaded, salons, error, selectedId: '', loads: 0,
    load: async () => { salonState.loads++; salonState.loaded = true; } };
  const salonStore = select => select(salonState);
  salonStore.getState = () => salonState;
  const calls = [], tokens = [];
  const api = { get: async (url, config) => {
    calls.push(config.params.branchId);
    tokens.push(config.headers.Authorization);
    const rows = lists[config.params.branchId];
    if (typeof rows === 'function') return rows();
    if (rows instanceof Error) throw rows;
    if (rows === 'switch') { auth.set({ user: { _id: 'other', roles: ['SALON_OWNER'] } }); return { data: { success: true, data: { bookings: [] } } }; }
    return { data: { success: true, data: { bookings: rows || [], count: (rows || []).length } } };
  } };
  const staff = loader({ ...mocks, 'services/api': { __esModule: true, default: api },
    'store/useAuthStore': { __esModule: true, default: authStore },
    'store/useOwnerSalonStore': { __esModule: true, default: salonStore, activeSalonId: () => '' },
  })('services/ownerStaffService').default;
  return { staff, calls, tokens, auth, salonState };
}

test('the salon that still lists the booking is found', async () => {
  const l = locator({ [S1]: [listed('e'.repeat(24))], [S2]: [listed(ID)] });
  assert.equal(await l.staff.locateSubstitute(ID), S2);
  assert.deepEqual(l.calls, [S1, S2]);
});

test('the salon named by the notice is asked first and alone', async () => {
  const l = locator({ [S1]: [listed('e'.repeat(24))], [S2]: [listed(ID)] });
  assert.equal(await l.staff.locateSubstitute(ID, () => true, S2), S2);
  assert.deepEqual(l.calls, [S2]);
});

test('a booking no longer listed at the named salon is resolved without asking others', async () => {
  const l = locator({ [S1]: [listed(ID)], [S2]: [] });
  assert.equal(await l.staff.locateSubstitute(ID, () => true, S2), null);
  assert.deepEqual(l.calls, [S2]);
});

test('a salon the owner does not operate is ignored and every own salon is searched', async () => {
  const STRANGER = '9'.repeat(24);
  for (const named of [STRANGER, 'bad', '', undefined]) {
    const l = locator({ [S1]: [], [S2]: [listed(ID)] });
    assert.equal(await l.staff.locateSubstitute(ID, () => true, named), S2, String(named));
    assert.ok(!l.calls.includes(STRANGER), String(named));
    assert.deepEqual(l.calls, [S1, S2], String(named));
  }
});

test('a salon that is not approved answers "not listed", not an error', async () => {
  const refused = Object.assign(new Error('forbidden'), { isAxiosError: true,
    response: { status: 403, data: { success: false, error: { code: 'BRANCH_NOT_APPROVED' } } } });
  assert.equal(await locator({ [S1]: refused, [S2]: [listed(ID)] }).staff.locateSubstitute(ID, () => true, S1), null);
  assert.equal(await locator({ [S1]: refused, [S2]: [listed(ID)] }).staff.locateSubstitute(ID), S2);
  assert.equal(await locator({ [S1]: refused, [S2]: [] }).staff.locateSubstitute(ID), null);
});

test('a failed read at the named salon is an error, not "resolved"', async () => {
  const down = Object.assign(new Error('server error'), { isAxiosError: true, response: { status: 500, data: {} } });
  await assert.rejects(locator({ [S1]: down, [S2]: [listed(ID)] }).staff.locateSubstitute(ID, () => true, S1), /server error/);
  await assert.rejects(locator({ [S1]: new Error('offline') }).staff.locateSubstitute(ID, () => true, S1), /offline/);
});

test('a notice from a salon added after the list was loaded is found after one refresh', async () => {
  const l = locator({ [S1]: [], [S2]: [listed(ID)] }, { salons: [{ _id: S1 }] });
  l.salonState.load = async () => { l.salonState.salons = [{ _id: S1 }, { _id: S2 }]; l.salonState.loaded = true; };
  assert.equal(await l.staff.locateSubstitute(ID, () => true, S2), S2);
});

test('a booking already reassigned or cancelled is reported as resolved', async () => {
  const l = locator({ [S1]: [], [S2]: [] });
  assert.equal(await l.staff.locateSubstitute(ID), null);
});

test('salons are loaded first when the owner opens a notice from a cold start', async () => {
  const l = locator({ [S1]: [listed(ID)] }, { loaded: false, salons: [{ _id: S1 }] });
  assert.equal(await l.staff.locateSubstitute(ID), S1);
  assert.equal(l.salonState.loads, 1);
});

test('an account switch during the search stops it', async () => {
  const l = locator({ [S1]: 'switch', [S2]: [listed(ID)] });
  await assert.rejects(l.staff.locateSubstitute(ID), /Account changed/);
  assert.deepEqual(l.calls, [S1]);
});

test('a failed salon read is an error, not a false "resolved"', async () => {
  const l = locator({ [S1]: new Error('offline') });
  await assert.rejects(l.staff.locateSubstitute(ID), /offline/);
  await assert.rejects(locator({}).staff.locateSubstitute('bad'), /unavailable/);
});

test('salons that cannot be loaded are reported', async () => {
  const l = locator({}, { loaded: false, salons: [], error: 'Your salons could not be loaded.' });
  l.salonState.load = async () => {};
  await assert.rejects(l.staff.locateSubstitute(ID), /could not be loaded/);
});

// ---------- opening the booking ----------
function bookingsScreen(rows) {
  const { mount, react } = hookRuntime();
  const opened = [];
  const Modal = props => { opened.push(props.booking); return null; };
  const load = loader({ ...mocks, react,
    'react-native': { ...native, FlatList: 'FlatList', RefreshControl: 'RefreshControl' },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'screens/Owner/Staff/useOwnerStaff': { useStaffScope: () => ({ ownerId: 'me', branchId: S1 }),
      useStaffRead: () => ({ data: rows, reload() {} }) },
    'services/ownerStaffService': { __esModule: true, default: {}, staffDate: () => '5 Jan 2099' },
    'screens/Owner/Staff/SubstituteModal': { __esModule: true, default: Modal },
  });
  const Screen = load('screens/Owner/Staff/OwnerBarberBookingsScreen').default;
  return { mount, Screen, opened, Modal };
}
const row = id => ({ bookingId: id, status: 'CONFIRMED', bookingDate: '2099-01-05', startTime: '10:00', endTime: '10:45',
  depositAmount: 240, barberId: 'b', services: '' });

test('the booking named by the notice opens once in the substitute panel', async () => {
  const s = bookingsScreen([row('x'.repeat(24)), row(ID)]);
  const view = s.mount(s.Screen, { navigation: { goBack() {} }, route: { params: { focus: ID } } });
  const tree = await settle(view);
  const panels = nodes(tree).filter(node => node.type === s.Modal);
  assert.equal(panels.length, 1);
  assert.equal(panels[0].props.booking.bookingId, ID);
});

test('a booking that no longer needs a substitute opens nothing', async () => {
  const s = bookingsScreen([row('x'.repeat(24))]);
  const view = s.mount(s.Screen, { navigation: { goBack() {} }, route: { params: { focus: ID } } });
  const tree = await settle(view);
  assert.equal(nodes(tree).filter(node => node.type === s.Modal).length, 0);
});

// ---------- lookup isolation and validation ----------
const listed = id => ({ bookingId: id, status: 'CONFIRMED', bookingDate: '2099-01-05', startTime: '10:00', endTime: '10:45' });
const OTHER = { _id: 'other', roles: ['SALON_OWNER'] };
const reply = data => ({ data: { success: true, data } });
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

test('an account switch while the salons load sends nothing for the new account', async () => {
  const l = locator({ [S1]: [listed(ID)] }, { loaded: false, salons: [{ _id: S1 }] });
  l.salonState.load = async () => { l.auth.set({ token: 'theirs', user: OTHER }); l.salonState.loaded = true; };
  await assert.rejects(l.staff.locateSubstitute(ID));
  assert.deepEqual(l.calls, []);
});

test('logout and losing the owner role stop the search before the next salon', async () => {
  for (const change of [{ token: null, user: null, isAuthenticated: false }, { user: { _id: 'me', roles: ['CUSTOMER'] } }]) {
    const l = locator({ [S1]: () => { l.auth.set(change); return reply({ bookings: [], count: 0 }); }, [S2]: [listed(ID)] });
    await assert.rejects(l.staff.locateSubstitute(ID));
    assert.deepEqual(l.calls, [S1]);
  }
});

test('signing out and back in during a read ends the old search', async () => {
  const l = locator({ [S1]: () => {
    l.auth.set({ token: null, user: null, isAuthenticated: false });
    l.auth.set({ token: 'new', user: { _id: 'me', roles: ['SALON_OWNER'] }, isAuthenticated: true });
    return reply({ bookings: [], count: 0 });
  }, [S2]: [listed(ID)] });
  await assert.rejects(l.staff.locateSubstitute(ID));
  assert.deepEqual(l.calls, [S1]);
});

test('a refreshed token keeps the search going and is used for the next salon', async () => {
  const l = locator({ [S1]: () => { l.auth.set({ token: 'fresh' }); return reply({ bookings: [], count: 0 }); }, [S2]: [listed(ID)] });
  assert.equal(await l.staff.locateSubstitute(ID), S2);
  assert.deepEqual(l.tokens, ['Bearer tok', 'Bearer fresh']);
});

test('only a signed-in salon owner can search', async () => {
  for (const change of [{ user: { _id: 'me', roles: ['CUSTOMER'] } }, { isAuthenticated: false }, { token: null }]) {
    const l = locator({ [S1]: [listed(ID)] });
    l.auth.set(change);
    await assert.rejects(l.staff.locateSubstitute(ID));
    assert.deepEqual(l.calls, []);
  }
});

test('a cancelled search asks no further salon', async () => {
  let open = true;
  const l = locator({ [S1]: () => { open = false; return reply({ bookings: [], count: 0 }); }, [S2]: [listed(ID)] });
  await assert.rejects(l.staff.locateSubstitute(ID, () => open));
  assert.deepEqual(l.calls, [S1]);
});

test('malformed answers are errors, never "not listed" and never a match', async () => {
  const bad = [{ bookings: [] }, { bookings: [], count: 1 }, { count: 0 }, { bookings: [null], count: 1 },
    { bookings: [{ ...listed(ID), status: 'CANCELLED' }], count: 1 }, { bookings: [{ ...listed(ID), bookingDate: 'x' }], count: 1 },
    { bookings: [{ ...listed(ID), bookingId: 'bad' }], count: 1 }];
  for (const data of bad) {
    const l = locator({ [S1]: () => reply(data) }, { salons: [{ _id: S1 }] });
    await assert.rejects(l.staff.locateSubstitute(ID), undefined, JSON.stringify(data));
  }
  const l = locator({ [S1]: () => ({ data: { success: false, data: { bookings: [], count: 0 } } }) }, { salons: [{ _id: S1 }] });
  await assert.rejects(l.staff.locateSubstitute(ID));
});

test('a stale salon list is read once more before a booking counts as gone', async () => {
  const l = locator({ [S1]: [], [S2]: [listed(ID)] }, { salons: [{ _id: S1 }] });
  l.salonState.load = async () => { l.salonState.loads++; l.salonState.salons = [{ _id: S1 }, { _id: S2 }]; };
  assert.equal(await l.staff.locateSubstitute(ID), S2);
  assert.deepEqual(l.calls, [S1, S2], 'the first salon is not asked twice');
  assert.equal(l.salonState.loads, 1);
});

test('one failed salon does not hide a booking in another, and is never read as "gone"', async () => {
  const refused = Object.assign(new Error('refused'), { response: { status: 500 } });
  assert.equal(await locator({ [S1]: refused, [S2]: [listed(ID)] }).staff.locateSubstitute(ID), S2);
  await assert.rejects(locator({ [S1]: refused, [S2]: [] }).staff.locateSubstitute(ID), /refused/);
});

test('a salon the refreshed list no longer holds cannot block the answer', async () => {
  const l = locator({ [S1]: Object.assign(new Error('refused'), { response: { status: 403 } }), [S2]: [] });
  l.salonState.load = async () => { l.salonState.salons = [{ _id: S2 }]; };
  assert.equal(await l.staff.locateSubstitute(ID), null);
});

test('a salon known not to be approved is never asked', async () => {
  const l = locator({ [S2]: [listed(ID)] }, { salons: [{ _id: S1, approvalStatus: 'PENDING' }, { _id: S2, approvalStatus: 'APPROVED' }] });
  assert.equal(await l.staff.locateSubstitute(ID), S2);
  assert.deepEqual(l.calls, [S2]);
});

// ---------- the inbox ----------
const B2 = 'b'.repeat(24), NB = 'd'.repeat(24);
const notice = (over = {}) => ({ _id: N, userId: 'me', type: 'SUBSTITUTE_NEEDED', bookingId: ID, isRead: false,
  title: 'A', message: '', sentAt: '2026-12-18T02:00:00.000Z', ...over });
const second = notice({ _id: NB, bookingId: B2, title: 'B' });
const pushTarget = (over = {}) => ({ bookingId: ID, account: 'me', notificationId: N, sentAt: '2026-12-18T02:00:00.000Z',
  type: 'SUBSTITUTE_NEEDED', ...over });

function inbox({ notifications = [notice(), second], params, roles = ['SALON_OWNER'], booking } = {}) {
  const { mount, react } = hookRuntime();
  const store = zustand.create(() => ({ token: 'tok', isAuthenticated: true, user: { _id: 'me', roles } }));
  const auth = Object.assign(select => (select ? select(store.getState()) : store.getState()), store);
  const salons = { salons: [{ _id: S1 }, { _id: S2 }], selectedId: S1, selections: [],
    select: id => { salons.selections.push(id); if (!salons.stuck) salons.selectedId = id; } };
  const salonStore = select => select(salons);
  salonStore.getState = () => salons;
  const marked = [], lookups = [], moves = [], listeners = { blur: [], focus: [] };
  const feed = { notifications, unreadCount: 2, fetchNotifications() {}, fetchUnreadCount() {}, refreshNotifications() {},
    loadMoreNotifications() {}, markAllAsRead() {}, markAsRead: id => {
      marked.push(id);
      feed.notifications = feed.notifications.map(row => row._id === id ? { ...row, isRead: true } : row);
    } };
  const props = { route: { params }, navigation: {
    focused: true, isFocused: () => props.navigation.focused, goBack() {},
    setParams: next => { props.route = { params: { ...props.route.params, ...next } }; },
    navigate: (...args) => { moves.push(args); props.navigation.leave(); },
    leave: () => { props.navigation.focused = false; listeners.blur.forEach(fn => fn()); },
    addListener: (name, fn) => { listeners[name]?.push(fn); return () => { listeners[name] = (listeners[name] || []).filter(x => x !== fn); }; },
  } };
  const load = loader({ ...mocks, react,
    'react-native': { ...native, FlatList: 'FlatList', RefreshControl: 'RefreshControl' },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' }, '@expo/vector-icons': { Ionicons: 'Icon' },
    'store/useAuthStore': { __esModule: true, default: auth },
    'store/useNotificationStore': { __esModule: true, default: () => feed },
    'store/useOwnerSalonStore': { __esModule: true, default: salonStore, activeSalonId: s => s.selectedId },
    'services/ownerStaffService': { __esModule: true, default: { locateSubstitute: (bookingId, open, branchId) => {
      const d = deferred(); lookups.push({ bookingId, open, branchId, ...d }); return d.promise; } } },
    'services/apiRequest': { request: async () => booking },
    'services/appointmentActions': { proposalOf: () => null, paymentOpen: () => false, customerAction() {}, actionError: String },
    'screens/Customer/Bookings/CancelBooking': { __esModule: true, default: 'CancelBooking' },
  });
  const Screen = load('screens/shared/notifications/NotificationsScreen').default;
  const view = mount(Screen, props);
  const show = () => settle(view);
  const tap = async item => {
    const list = nodes(await show()).find(node => node.type === 'FlatList');
    list.props.renderItem({ item }).props.onPress();
    return show();
  };
  const press = async title => { button(await show(), title).props.onPress(); return show(); };
  return { auth, salons, marked, lookups, moves, feed, props, view, Screen, show, tap, press, mount };
}

test('opening a notice selects the salon, opens the booking and marks the notice read once', async () => {
  const h = inbox();
  assert.match(words(await h.tap(notice())), /Finding the booking/);
  assert.deepEqual(h.marked, [], 'nothing is read before the booking is verified');
  h.lookups[0].resolve(S2);
  await h.show();
  assert.equal(h.moves[0][0], 'OwnerBarberBookings');
  assert.deepEqual(h.moves[0][1].scope, { ownerId: 'me', branchId: S2 });
  assert.equal(h.moves[0][1].focus, ID);
  assert.deepEqual(h.marked, [N]);
});

test('A then B: B wins, and the late A neither moves, marks nor clears B', async () => {
  const h = inbox();
  await h.tap(notice());
  await h.tap(second);
  assert.deepEqual(h.lookups.map(l => l.bookingId), [ID, B2]);
  h.lookups[0].resolve(S2);
  const tree = await h.show();
  assert.deepEqual([h.moves.length, h.salons.selections, h.marked], [0, [], []]);
  assert.match(words(tree), /Finding the booking/);
  h.lookups[1].resolve(S1);
  await h.show();
  assert.equal(h.moves.length, 1);
  assert.equal(h.moves[0][1].focus, B2);
  assert.deepEqual(h.marked, [NB]);
});

test('a failed A after B leaves the B search alone', async () => {
  const h = inbox();
  await h.tap(notice());
  await h.tap(second);
  h.lookups[0].reject(new Error('A failed'));
  assert.match(words(await h.show()), /Finding the booking/);
});

test('an earlier answer after B was opened does nothing', async () => {
  const h = inbox();
  await h.tap(notice());
  await h.tap(second);
  h.lookups[1].resolve(S1);
  await h.show();
  h.lookups[0].resolve(S2);
  await h.show();
  assert.deepEqual([h.moves.length, h.salons.selections], [1, [S1]]);
});

test('repeated taps on the same notice share one search, and it can be opened again later', async () => {
  const h = inbox();
  await h.tap(notice());
  await h.tap(notice());
  assert.equal(h.lookups.length, 1);
  h.lookups[0].resolve(null);
  await h.show();
  await h.tap(notice());
  assert.equal(h.lookups.length, 2);
});

test('another kind of notice replaces a running search', async () => {
  const h = inbox();
  await h.tap(notice());
  await h.tap(notice({ _id: NB, type: 'BOOKING_AUTO_CANCELLED' }));
  h.lookups[0].resolve(S2);
  await h.show();
  assert.equal(h.moves.length, 0);
  assert.deepEqual(h.marked, [NB]);
});

test('Close, leaving the screen, unmounting and an account change all abandon the search', async () => {
  const ways = {
    close: h => h.press('Close'),
    blur: h => h.props.navigation.leave(),
    'blur and return': h => { h.props.navigation.leave(); h.props.navigation.focused = true; },
    unmount: h => h.view.unmount(),
    account: h => h.auth.setState({ user: OTHER }),
    role: h => h.auth.setState({ user: { _id: 'me', roles: ['CUSTOMER'] } }),
    logout: h => h.auth.setState({ user: null, token: null, isAuthenticated: false }),
  };
  for (const [name, leave] of Object.entries(ways)) {
    const h = inbox();
    await h.tap(notice());
    await leave(h);
    if (name !== 'unmount') await h.show();
    assert.equal(h.lookups[0].open?.(), false, name + ' stops further requests');
    h.lookups[0].resolve(S2);
    await tick();
    const text = name === 'unmount' ? '' : words(await h.show());
    assert.deepEqual([h.moves.length, h.salons.selections.length, h.marked.length], [0, 0, 0], name);
    assert.doesNotMatch(text, /Finding the booking/, name + ' leaves no stuck message');
  }
});

test('a failed search is neutral, marks nothing and can be retried', async () => {
  const h = inbox();
  await h.tap(notice());
  h.lookups[0].reject(new Error('This barber does not belong to your salon'));
  const text = words(await h.show());
  assert.match(text, /could not confirm/i);
  assert.doesNotMatch(text, /no longer|reassigned|does not belong/);
  assert.deepEqual(h.marked, []);
  await h.press('Try again');
  assert.equal(h.lookups.length, 2);
  h.lookups[1].resolve(S2);
  await h.show();
  assert.equal(h.moves.length, 1);
});

test('a booking absent from every verified list is described without guessing why', async () => {
  const h = inbox();
  await h.tap(notice());
  h.lookups[0].resolve(null);
  const text = words(await h.show());
  assert.match(text, /no longer listed as needing a substitute/);
  assert.doesNotMatch(text, /reassigned|cancelled|started/);
  assert.deepEqual(h.marked, [N]);
});

test('if the salon cannot be selected nothing opens and nothing is marked', async () => {
  const h = inbox();
  h.salons.stuck = true;
  await h.tap(notice());
  h.lookups[0].resolve(S2);
  assert.match(words(await h.show()), /could not confirm/i);
  assert.deepEqual([h.moves.length, h.marked.length], [0, 0]);
});

test('the lookup is given the salon from the notice', async () => {
  for (const [named, expected] of [[{ branchId: S2 }, S2], [{}, undefined]]) {
    const h = inbox({ notifications: [notice()], params: { ownerBooking: pushTarget(named) } });
    await h.show();
    assert.equal(h.lookups[0].branchId, expected, JSON.stringify(named));
    assert.equal(h.lookups[0].bookingId, ID);
  }
});

test('a push that beats the inbox is marked once its own row arrives', async () => {
  const h = inbox({ notifications: [], params: { ownerBooking: pushTarget() } });
  await h.show();
  h.lookups[0].resolve(S2);
  await h.show();
  assert.equal(h.moves.length, 1);
  assert.deepEqual(h.marked, []);
  h.feed.notifications = [notice()];
  await h.show();
  assert.deepEqual(h.marked, [N]);
});

test('a row that does not match the opened notice exactly is not marked', async () => {
  for (const over of [{ userId: 'other' }, { bookingId: B2 }, { type: 'BOOKING_AUTO_CANCELLED' }, { sentAt: '2026-12-18T05:00:00.000Z' }]) {
    const h = inbox({ notifications: [notice(over)], params: { ownerBooking: pushTarget() } });
    await h.show();
    h.lookups[0].resolve(S2);
    await h.show();
    assert.equal(h.moves.length, 1);
    assert.deepEqual(h.marked, [], JSON.stringify(over));
  }
});

test('a remounted inbox does not replay a push it already handled', async () => {
  const target = pushTarget();
  const h = inbox({ params: { ownerBooking: target } });
  await h.show();
  h.view.unmount();
  h.lookups[0].resolve(S2);
  h.props.route = { params: { ownerBooking: target } };
  h.props.navigation.focused = true;
  const again = h.mount(h.Screen, h.props);
  await settle(again);
  assert.equal(h.lookups.length, 1);
});

test('a substituted customer is pointed to the terms, not promised a refund', async () => {
  const booking = { _id: ID, statusId: { name: 'CONFIRMED' }, appointmentCode: 'K1', substitutedAt: '2026-12-18T02:00:00Z' };
  const h = inbox({ roles: ['CUSTOMER'], booking, notifications: [notice({ type: 'BOOKING_SUBSTITUTED' })] });
  const tree = await h.tap(notice({ type: 'BOOKING_SUBSTITUTED' }));
  const panel = nodes(tree).find(node => node.type?.name === 'AppointmentActions');
  const actions = h.mount(panel.type, panel.props);
  const shown = await settle(actions);
  actions.unmount();
  assert.match(words(shown), /Review the cancellation terms to check whether your deposit qualifies for a refund/);
  assert.doesNotMatch(words(shown), /1 hour|can cancel for a refund/);
  const cancel = nodes(shown).find(node => node.type === 'CancelBooking');
  assert.equal(cancel.props.bookingId, ID);
  assert.equal(typeof cancel.props.onChanged, 'function');
});

// ---------- cold start ----------
function coldStart({ routes = [{ name: 'Owner' }], user = { _id: 'me', roles: ['SALON_OWNER'] } } = {}) {
  const auth = zustand.create(() => ({ isInitializing: true, isAuthenticated: false, token: null, user: null }));
  const nav = { ready: false, routes }, moves = [], events = {};
  const { react, mount } = hookRuntime();
  const hook = loader({ react,
    'expo-notifications': { getLastNotificationResponse: () => null },
    'navigation/navigationRef': { __esModule: true, default: {
      isReady: () => nav.ready, getRootState: () => ({ index: 0, routeNames: ['Customer', 'Barber', 'Owner'], routes: nav.routes }),
      addListener: (name, fn) => { events[name] = fn; return () => {}; }, navigate: (...args) => moves.push(args) } },
    'services/pushNotificationService': { __esModule: true, default: {
      addNotificationResponseListener: fn => { events.tap = fn; }, addNotificationReceivedListener() {} } },
    'store/useAuthStore': { __esModule: true, default: auth },
    'store/useNotificationStore': { __esModule: true, default: { getState: () => ({ fetchUnreadCount() {} }) } },
  })('hooks/usePushNotificationHandler').default;
  let denied = false;
  const view = mount(() => hook(denied), {});
  view.render();
  return { auth, nav, moves,
    signIn: () => { auth.setState({ isInitializing: false, isAuthenticated: true, token: 't', user }); nav.ready = true; events.ready(); },
    stack: names => { nav.routes = [{ name: 'Owner', state: { routeNames: names } }]; events.state(); },
    state: () => events.state(),
    deny: value => { denied = value; view.render(); },
    tap: (over = {}) => events.tap({ notification: { request: { identifier: 'x', content: { data: {
      type: 'SUBSTITUTE_NEEDED', recipientId: 'me', notificationId: N, bookingId: ID, sentAt: '2026-12-18T02:00:00.000Z', ...over } } } } }),
  };
}
const OPERATING = ['OwnerTabs', 'Notifications', 'OwnerBarberBookings'], ONBOARDING = ['OwnerApplications', 'OwnerApplicationForm'];
const opened = moves => moves.filter(move => move[1]?.params?.ownerBooking);

test('a cold-start owner tap waits for the operating stack and is delivered once', () => {
  const h = coldStart();
  h.tap();
  h.signIn();
  h.state();
  assert.equal(opened(h.moves).length, 0, 'the gate is still deciding');
  h.stack(OPERATING);
  assert.equal(opened(h.moves).length, 1);
  assert.equal(opened(h.moves)[0][1].params.ownerBooking.bookingId, ID);
  h.state();
  h.tap();
  assert.equal(opened(h.moves).length, 1, 'the same delivery never opens twice');
});

test('an owner limited to onboarding never reaches an operating screen, even if approved later', () => {
  const h = coldStart();
  h.tap();
  h.signIn();
  h.stack(ONBOARDING);
  h.stack(OPERATING);
  assert.equal(h.moves.filter(move => move[1]).length, 0);
});

test('logout or an account switch while the gate loads drops the waiting tap', () => {
  for (const user of [null, OTHER]) {
    const h = coldStart();
    h.tap();
    h.signIn();
    h.auth.setState(user ? { user } : { user: null, token: null, isAuthenticated: false });
    h.auth.setState({ user: { _id: 'me', roles: ['SALON_OWNER'] }, token: 't2', isAuthenticated: true });
    h.stack(OPERATING);
    assert.equal(h.moves.filter(move => move[1]).length, 0);
  }
});

test('a token refresh while the gate loads keeps the waiting tap', () => {
  const h = coldStart();
  h.tap();
  h.signIn();
  h.auth.setState({ token: 'fresh' });
  h.stack(OPERATING);
  assert.equal(opened(h.moves).length, 1);
});

test('an owner whose access was denied loses the waiting tap', () => {
  const h = coldStart();
  h.tap();
  h.signIn();
  h.deny(true);
  h.deny(false);
  h.stack(OPERATING);
  assert.equal(h.moves.filter(move => move[1]).length, 0);
});

test('a later tap replaces one still waiting', () => {
  const h = coldStart();
  h.tap();
  h.signIn();
  h.tap({ notificationId: NB, bookingId: B2 });
  h.stack(OPERATING);
  assert.deepEqual(opened(h.moves).map(move => move[1].params.ownerBooking.bookingId), [B2]);
});

test('if the owner area is not mounted it is opened once, then the booking follows', () => {
  const h = coldStart({ routes: [{ name: 'Customer' }] });
  h.tap();
  h.signIn();
  h.state();
  h.state();
  assert.deepEqual(h.moves, [['Owner']]);
  h.stack(OPERATING);
  assert.equal(opened(h.moves).length, 1);
});

// ---------- focus on the bookings screen ----------
function focusScreen(rows, params) {
  const { mount, react } = hookRuntime();
  const state = { scope: { ownerId: 'me', branchId: S1 }, data: rows, reloads: 0 };
  const Modal = () => null;
  const blur = [];
  const load = loader({ ...mocks, react,
    'react-native': { ...native, FlatList: 'FlatList', RefreshControl: 'RefreshControl' }, '@expo/vector-icons': { Ionicons: 'Icon' },
    'screens/Owner/Staff/useOwnerStaff': { useStaffScope: () => state.scope,
      useStaffRead: () => ({ data: state.data, reload() { state.reloads++; state.data = state.next || [...state.data]; } }) },
    'services/ownerStaffService': { __esModule: true, default: {}, staffDate: () => '5 Jan 2099' },
    'screens/Owner/Staff/SubstituteModal': { __esModule: true, default: Modal },
  });
  const props = { navigation: { goBack() {}, addListener: (name, fn) => { if (name === 'blur') blur.push(fn); return () => {}; } }, route: { params } };
  const view = mount(load('screens/Owner/Staff/OwnerBarberBookingsScreen').default, props);
  const show = () => settle(view);
  const page = tree => words(tree) + nodes(tree).filter(n => n.type === 'FlatList').map(n => words(n.props.ListHeaderComponent)).join('');
  return { state, show, page, leave: () => blur.forEach(fn => fn()),
    modals: async () => nodes(await show()).filter(node => node.type === Modal),
    go: params => { props.route = { params }; } };
}

test('booking A then B on the same screen open in turn, each with its own panel', async () => {
  const s = focusScreen([row(ID), row(B2)], { focus: ID });
  const [first] = await s.modals();
  assert.equal(first.props.booking.bookingId, ID);
  s.go({ focus: B2 });
  const [next] = await s.modals();
  assert.equal(next.props.booking.bookingId, B2);
  assert.notEqual(next.props.key, first.props.key, 'a chosen barber or reason is not carried over');
});

test('a refresh does not reopen a closed panel, but the same booking can be opened again', async () => {
  const s = focusScreen([row(ID)], { focus: ID });
  (await s.modals())[0].props.close();
  s.state.data = [row(ID)];
  assert.equal((await s.modals()).length, 0);
  s.go({ focus: ID });
  assert.equal((await s.modals()).length, 1);
});

test('a later target is judged on a fresh list, not the one already on screen', async () => {
  const s = focusScreen([row(ID)], { focus: ID });
  await s.modals();
  s.state.next = [row(B2)];
  s.go({ focus: B2 });
  assert.equal((await s.modals())[0].props.booking.bookingId, B2);
  assert.equal(s.state.reloads, 1);
});

test('a booking gone before the list loads is explained', async () => {
  const s = focusScreen([row(B2)], { focus: ID });
  assert.match(s.page(await s.show()), /no longer listed as needing a substitute/);
  s.go({ focus: B2 });
  assert.doesNotMatch(s.page(await s.show()), /no longer listed/);
});

test('a salon change or leaving the screen closes the open booking', async () => {
  const s = focusScreen([row(ID)], { focus: ID });
  await s.modals();
  s.state.scope = { ownerId: 'me', branchId: S2 };
  s.state.data = undefined;
  assert.equal((await s.modals()).length, 0);
  const t = focusScreen([row(ID)], { focus: ID });
  await t.modals();
  t.leave();
  assert.equal((await t.modals()).length, 0);
});

test('Staff and barber-profile visits open nothing by themselves', async () => {
  for (const params of [undefined, { scope: {} }, { barberProfileId: 'p', barberUserId: 'b' }]) {
    const s = focusScreen([row(ID)], params);
    assert.equal((await s.modals()).length, 0);
    assert.doesNotMatch(s.page(await s.show()), /no longer listed/);
  }
});

// ---------- unchanged routing ----------
test('a reassigned booking stays in the previous barber inbox, a new one opens', () => {
  const { routeOrInbox } = loader(mocks)('utils/noticeRoute');
  const to = type => routeOrInbox({ ...notice(), type }, ['BARBER'], 'me')[1].screen;
  assert.equal(to('BOOKING_REASSIGNED'), 'Notifications');
  assert.equal(to('BOOKING_REQUEST'), 'BookingRequestDetails');
});
