// P4-44: LOYALTY_EARNED opens the existing Rewards sheet behind m7Notices. The real route rules, push handler,
// notification store, inbox, profile, Rewards sheet and loyalty service run together. Only the HTTP client,
// the session and React Navigation are replaced.
const test = require('node:test');
const assert = require('node:assert/strict');
const { StackRouter } = require('@react-navigation/core');
const ui = require('./support/ui.cjs');
const fixtures = require('./support/m7Fixtures.cjs');

const { loader, deferred, pressText, nodes, text, all, icon, labelled, native, hookRuntime, session, zustand, base, tick } = ui;
const { ids, ok, points, bonusPoints, completedLegacy, completedGeneric, completedUnpaid, visit, unknownType,
  errors, inbox, unreadCount, rewards, rewardsHistory } = fixtures;
const copy = value => structuredClone(value);
const CUSTOMER = { _id: ids.customer, roles: ['CUSTOMER'] };
const withRoles = (...roles) => ({ ...CUSTOMER, roles });
const SUMMARY = '/api/customer/me/loyalty', HISTORY = SUMMARY + '/history';

// Renders function components in place and keeps their state between renders.
function deepView(Root, props, mount) {
  const hosts = new Map(), seen = new Set();
  const draw = (node, path) => {
    if (Array.isArray(node)) return node.map((child, i) => draw(child, `${path}.${child?.props?.key ?? i}`));
    if (!node || typeof node !== 'object') return node;
    if (typeof node.type === 'function') {
      const key = `${path}/${node.type.name}`;
      seen.add(key);
      if (!hosts.has(key)) { const own = {}; hosts.set(key, { own, view: mount(node.type, own) }); }
      const host = hosts.get(key);
      Object.keys(host.own).forEach(name => delete host.own[name]);
      Object.assign(host.own, node.props);
      return draw(host.view.render(), key);
    }
    if (node.type === 'Modal' && !node.props.visible) return null;
    return { ...node, props: { ...node.props, children: draw(node.props?.children, `${path}/${String(node.type)}`) } };
  };
  return {
    render() {
      seen.clear();
      const tree = draw({ type: Root, props }, '');
      for (const [key, host] of hosts) if (!seen.has(key)) { host.view.unmount(); hosts.delete(key); }
      return tree;
    },
    unmount() { hosts.forEach(host => host.view.unmount()); hosts.clear(); },
  };
}

// The screen a nested navigate() ends on, with its params.
const landing = ([root, params]) => {
  const path = [root];
  while (params?.screen) { path.push(params.screen); params = params.params; }
  return { path: path.join('/'), params };
};
const PROFILE = 'Customer/CustomerTabs/Profile/CustomerProfile';

function app({ flag = true, redemption = false, user = CUSTOMER, home = 'Customer', signedIn = true, last = null,
  reply = {} } = {}) {
  const guest = { token: null, isAuthenticated: false, isInitializing: false, user: null };
  const member = { token: 'tokA', isAuthenticated: true, isInitializing: false, user };
  const { store, sign } = session(signedIn ? member : { ...guest, isInitializing: true });
  const { react, mount } = hookRuntime();
  const calls = [], moves = [], events = {}, alerts = [], saves = [];
  const nav = { ready: signedIn, focusLast: false };
  // Canned answers. A reply can be a value, an Error-like object or a function; 'hold' waits for the test.
  const answers = { rows: [], unread: 0, summary: rewards, history: rewardsHistory, read: null, ...reply };
  const send = (method, url, config, fallback) => {
    const call = { method, url, page: config?.params?.page, token: config?.headers?.Authorization, ...deferred() };
    calls.push(call);
    const value = typeof fallback === 'function' ? fallback(call) : fallback;
    if (value !== 'hold') value?.isAxiosError ? call.reject(value) : call.resolve({ data: copy(value) });
    return call.promise;
  };
  const api = {
    get: (url, config) => send('GET', url, config, url === SUMMARY ? answers.summary : url === HISTORY ? answers.history
      : /unread-count$/.test(url) ? unreadCount(answers.unread)
        : ok({ notifications: answers.rows, pagination: { page: 1, limit: 20, total: answers.rows.length, totalPages: 1 } })),
    patch: (url, body, config) => send('PATCH', url, config, answers.read ?? (() => {
      const row = answers.rows.find(item => url.includes(item._id));
      return ok({ ...row, isRead: true, readAt: fixtures.NOW });
    })),
  };
  const screen = params => {
    const listeners = { focus: new Set(), blur: new Set() };
    const props = { route: { params }, navigation: {
      focused: true, isFocused: () => props.navigation.focused, goBack() {}, navigate() {}, getParent: () => null,
      setParams: next => { props.route = { params: { ...props.route.params, ...next } }; },
      addListener: (name, fn) => { listeners[name]?.add(fn); return () => listeners[name]?.delete(fn); },
      set: focused => {
        if (props.navigation.focused === focused) return;
        props.navigation.focused = focused;
        [...listeners[focused ? 'focus' : 'blur']].forEach(fn => fn());
      },
    } };
    return props;
  };
  const profileProps = screen(undefined), inboxProps = screen(undefined), editProps = screen(undefined);
  const backs = [];
  editProps.navigation.goBack = () => backs.push('back');
  sign({ updateUser: next => sign({ user: { ...store.getState().user, ...next } }) });
  profileProps.navigation.focused = false;
  const ref = {
    isReady: () => nav.ready,
    getRootState: () => ({ index: 0, routeNames: ['Customer', 'Barber', 'Owner'],
      routes: [{ name: home, state: { routeNames: ['OwnerTabs', 'Notifications'] } }] }),
    addListener: (name, fn) => { events[name] = fn; return () => {}; },
    navigate: (...args) => { moves.push(args); },
  };
  const cache = { value: last };
  const load = loader({ ...base, react, zustand,
    'react-native': { ...native, Alert: { alert: (...args) => alerts.push(args) } },
    'expo-image-picker': {},
    'services/customerProfileService': { __esModule: true, default: { updateMyProfile: () => { const d = deferred(); saves.push(d); return d.promise; } } },
    'expo-notifications': { getLastNotificationResponse: () => cache.value, clearLastNotificationResponse: () => { cache.value = null; } },
    '@react-navigation/native': {
      useNavigation: () => profileProps.navigation,
      // Same rules as the library: once per focus, and again when the callback changes while focused.
      useFocusEffect: effect => react.useEffect(() => {
        let ran = false, stop;
        const run = () => { if (!ran) { stop = effect(); ran = true; } };
        const { navigation } = profileProps;
        if (navigation.isFocused()) run();
        const offFocus = navigation.addListener('focus', run);
        const offBlur = navigation.addListener('blur', () => { stop?.(); stop = undefined; ran = false; });
        return () => { stop?.(); offFocus(); offBlur(); };
      }, [effect]),
    },
    'utils/featureFlags': { supports: name => (flag && name === 'm7Notices') || (redemption && name === 'redemption') },
    'navigation/navigationRef': { __esModule: true, default: ref },
    'services/api': { __esModule: true, default: api },
    'services/pushNotificationService': { __esModule: true, default: {
      addNotificationResponseListener: fn => { events.tap = fn; }, addNotificationReceivedListener: fn => { events.foreground = fn; } } },
    'store/useAuthStore': { __esModule: true, default: store },
    'store/useOwnerSalonStore': { __esModule: true, default: Object.assign(() => ({}), { getState: () => ({}) }), activeSalonId: () => null },
    'services/ownerStaffService': { __esModule: true, default: {} },
    'services/apiRequest': { request: () => new Promise(() => {}) },
    'services/appointmentActions': { proposalOf: () => null, paymentOpen: () => false, customerAction() {}, actionError: String },
    'screens/Customer/Bookings/CancelBooking': { __esModule: true, default: 'CancelBooking' },
    'components/shared/ReviewList': { __esModule: true, default: 'ReviewList' },
  });
  const notices = load('store/useNotificationStore').default;
  mount(() => load('hooks/usePushNotificationHandler').default(), {}).render();
  const views = {};
  const draw = async name => {
    const [path, props] = name === 'editor' ? ['screens/Customer/Profile/EditCustomerProfileScreen', editProps] : name === 'profile' ? ['screens/Customer/Profile/CustomerProfileScreen', profileProps]
      : ['screens/shared/notifications/NotificationsScreen', inboxProps];
    views[name] ??= deepView(load(path).default, props, mount);
    let tree;
    for (let i = 0; i < 6; i++) { tree = views[name].render(); await tick(); }
    return tree;
  };
  const h = {
    alerts, saves, backs,
    edit: async name => {
      const field = tree => all(tree, 'TextInput').find(n => n.props.placeholder === 'Enter your full name');
      const tree = await draw('editor');
      if (name !== undefined) field(tree).props.onChangeText(name);
      return field(await draw('editor')).props.value;
    },
    editor: () => draw('editor'),
    closeEditor: () => { views.editor.unmount(); delete views.editor; },
    answer: (title, asked = alerts.at(-1)) => asked[2].find(button => button.text === title).onPress?.(),
    calls, moves, nav, sign, answers, notices, events,
    route: (data, roles = user.roles, options) => load('utils/noticeRoute').routeOrInbox(data, roles, ids.customer, options),
    guest: () => sign(guest),
    restore: () => { sign(member); nav.ready = true; events.ready(); },
    tap: (push, identifier = 'x') => events.tap({ notification: { request: { identifier, content: { data: copy(push) } } } }),
    receive: event => notices.getState().addNotification(copy(event.socket.data)),
    count: url => calls.filter(call => call.method === 'GET' && call.url === url).length,
    reads: () => calls.filter(call => call.method === 'PATCH').map(call => call.url),
    // Carries the last navigate() to the profile. The real order of focus and params is not fixed.
    arrive: async (move = moves.at(-1)) => {
      const { path, params } = landing(move);
      assert.equal(path, PROFILE);
      inboxProps.navigation.set(false);
      if (!nav.focusLast) profileProps.navigation.set(true);
      if (views.profile) await draw('profile');
      profileProps.route = { params };
      if (nav.focusLast) { await draw('profile'); profileProps.navigation.set(true); }
      return draw('profile');
    },
    profile: () => draw('profile'),
    showProfile: () => { profileProps.navigation.set(true); return draw('profile'); },
    leaveProfile: () => profileProps.navigation.set(false),
    remountProfile: () => { views.profile.unmount(); delete views.profile; },
    params: () => profileProps.route.params,
    inbox: () => { profileProps.navigation.set(false); inboxProps.navigation.set(true); return draw('inbox'); },
    tapRow: async event => {
      const list = all(await h.inbox(), 'FlatList')[0];
      list.props.renderItem({ item: list.props.data.find(row => row._id === event.row._id) }).props.onPress();
      return draw('inbox');
    },
  };
  return h;
}

const sheets = tree => nodes(tree).filter(n => n.props?.accessibilityRole === 'header' && text(n) === 'Trimly Rewards');
const isOpen = tree => { assert.ok(sheets(tree).length < 2, 'never two sheets'); return sheets(tree).length === 1; };
const opened = moves => moves.filter(move => landing(move).path === PROFILE);
const inboxOf = root => [root, { screen: 'Notifications', initial: false }];
const change = (event, row, data) => ({ ...event.row, ...row, data: { ...event.row.data, ...data } });
const summaryOf = patch => ok({ ...rewards.data, ...patch });
const pageOf = (page, total) => ok({ items: Array.from({ length: Math.min(10, total - (page - 1) * 10) }, (_, i) => ({
  _id: `${page}-${i}`, type: 'EARN', points: 15, balanceAfter: 115, reason: `Visit ${page}-${i}`, createdAt: fixtures.NOW })),
page, limit: 10, total, totalPages: Math.ceil(total / 10) });

// ---------- A. contract ----------
test('a loyalty row, socket row and push all name the same notice and open Rewards', () => {
  const h = app();
  for (const event of [points, bonusPoints]) {
    for (const data of [event.row, event.socket.data, event.push, { ...event.row, isRead: true }]) {
      const { path, params } = landing(h.route(data));
      assert.equal(path, PROFILE);
      assert.equal(params.openRewards, true);
      const target = params.loyaltyNotice;
      assert.deepEqual([target.account, target.notificationId, target.bookingId, target.sentAt],
        [ids.customer, event.row._id, event.row.bookingId, fixtures.NOW]);
      // Neither the award nor the wording travels with the navigation.
      assert.doesNotMatch(JSON.stringify(params), /pointsAwarded|loyalty points|balance/i);
    }
  }
});

test('a malformed loyalty notice for this account stays in its own inbox', () => {
  const h = app();
  const bad = {
    'no points': change(points, {}, { pointsAwarded: undefined }), 'zero points': change(points, {}, { pointsAwarded: 0 }),
    'negative points': change(points, {}, { pointsAwarded: -15 }), 'fractional points': change(points, {}, { pointsAwarded: 1.5 }),
    'text points': change(points, {}, { pointsAwarded: '15' }), 'bad booking': change(points, { bookingId: 'x' }, { bookingId: 'x' }),
    'other nested booking': change(points, {}, { bookingId: ids.otherBooking }),
    'other nested type': change(points, {}, { type: 'BOOKING_COMPLETED' }),
    'other nested notice': change(points, {}, { notificationId: bonusPoints.row._id }),
    'no role': change(points, {}, { recipientRole: undefined }), 'no recipient': change(points, { userId: undefined }),
    'push without a notice id': { ...points.push, notificationId: undefined },
    'push without a role': { ...points.push, recipientRole: undefined },
    'push without a booking': { ...points.push, bookingId: undefined },
    // The stored row names the role in data, the push at the top level. The other place does not count.
    'row with the role outside data': { ...change(points, {}, { recipientRole: undefined }), recipientRole: 'CUSTOMER' },
    'push with the role only in data': { ...points.push, recipientRole: undefined, data: { recipientRole: 'CUSTOMER' } },
    'row naming the account as a push does': { ...points.row, userId: undefined, recipientId: ids.customer },
  };
  for (const sentAt of [undefined, null, '', 'yesterday', '1', '2026-12-22', '2026-13-45T10:30:00.000Z', 1766399400000]) {
    bad[`row sent at ${sentAt}`] = { ...points.row, sentAt };
    bad[`push sent at ${sentAt}`] = { ...points.push, sentAt };
  }
  for (const [name, data] of Object.entries(bad)) assert.deepEqual(h.route(data), inboxOf('Customer'), name);
});

test('another recipient, a contradictory role and a role not held open nothing', () => {
  const h = app({ user: withRoles('CUSTOMER', 'BARBER') });
  for (const data of [{ ...points.push, recipientId: ids.otherAccount }, change(points, { userId: ids.otherAccount }),
    change(points, {}, { recipientId: ids.otherAccount }), { ...points.push, data: { recipientRole: 'BARBER' } },
    { ...points.row, recipientRole: 'BARBER' },
    { ...points.push, recipientRole: 'ADMIN' }, { ...points.push, recipientRole: 'SALON_OWNER' }]) assert.equal(h.route(data), null);
  // Addressed to this account's barber side, a loyalty notice is not a customer notice.
  assert.deepEqual(h.route({ ...points.push, recipientRole: 'BARBER' }), inboxOf('Barber'));
  assert.equal(h.route(points.push, ['BARBER']), null);
});

test('tapping a malformed loyalty row neither opens Rewards nor marks it read', async () => {
  const rows = [{ ...points.row, sentAt: null }, { ...points.row, sentAt: 'soon' }, change(points, {}, { pointsAwarded: 0 }),
    { ...change(points, {}, { recipientRole: undefined }), recipientRole: 'CUSTOMER' }];
  for (const flag of [true, false]) {
    for (const row of rows) {
      const h = app({ flag, reply: { rows: [row, unknownType.row], unread: 2 } });
      await h.tapRow({ row });
      assert.deepEqual(h.moves, []);
      assert.equal(h.reads().length, flag ? 0 : 1, 'with the flag off a tap marks it, as before');
      await h.tapRow(unknownType);
      assert.ok(h.reads().at(-1).includes(unknownType.row._id), 'other notices are still read by a tap');
    }
  }
  // Even asked directly, a notice without a delivery time is never marked.
  const h = app({ reply: { rows: [{ ...points.row, sentAt: null }] } });
  for (const sentAt of [undefined, 'soon']) {
    const result = await h.notices.getState().markOpened({ account: ids.customer, type: points.row.type,
      bookingId: ids.booking, notificationId: points.row._id, sentAt });
    assert.equal(result.success, false);
  }
  assert.deepEqual(h.reads(), []);
});

// ---------- B. navigation ----------
test('an inbox tap opens Rewards with the API balance and history, then marks only that notice', async () => {
  const h = app({ reply: { rows: [completedGeneric.row, points.row], unread: 2 } });
  const list = await h.inbox();
  assert.equal(h.moves.length, 0);
  assert.deepEqual(h.reads(), [], 'showing a notice is not reading it');
  const item = all(list, 'FlatList')[0].props.renderItem({ item: points.row });
  assert.equal(icon(item, 'gift-outline').length, 1);
  assert.match(text(item), /Points added .*You earned 15 loyalty points for your visit\./);
  await h.tapRow(points);
  assert.deepEqual(h.reads(), [], 'nothing is marked before Rewards opens');
  const tree = await h.arrive();
  assert.ok(isOpen(tree));
  assert.match(text(tree), /115 points .*Paid visits · 3 .*2 paid visits to your next bonus/);
  assert.match(text(tree), /\+ ?15 points Balance 115/);
  assert.deepEqual([h.count(SUMMARY), h.count(HISTORY)], [1, 1]);
  assert.deepEqual(h.reads().map(url => url.includes(points.row._id)), [true]);
});

test('focus, the notice and the sheet share one request each, whichever comes first', async () => {
  for (const focusLast of [false, true]) {
    const h = app();
    h.nav.focusLast = focusLast;
    await h.showProfile();
    h.leaveProfile();
    assert.equal(h.count(SUMMARY), 1);
    h.tap(points.push);
    assert.ok(isOpen(await h.arrive()));
    assert.deepEqual([h.count(SUMMARY), h.count(HISTORY)], [2, 1], `focusLast ${focusLast}`);
  }
});

test('a cold-start tap waits for the session and navigation, and is delivered once', async () => {
  const response = { notification: { request: { identifier: 'x', content: { data: copy(points.push) } } } };
  const h = app({ signedIn: false, last: response });
  assert.equal(h.moves.length, 0);
  h.sign({ token: 'tokA', isAuthenticated: true, isInitializing: false, user: CUSTOMER });
  assert.equal(h.moves.length, 0, 'the session is ready before the navigator');
  h.nav.ready = true;
  h.events.ready();
  h.events.state();
  h.events.tap(response);
  assert.equal(opened(h.moves).length, 1);
  assert.ok(isOpen(await h.arrive()));
});

test('duplicate deliveries of one notice navigate once and count once', async () => {
  const h = app({ reply: { rows: [points.row, completedGeneric.row], unread: 2 } });
  visit.confirmed.forEach(h.receive);
  h.receive(points);
  h.events.foreground(points.push);
  await tick();
  assert.equal(h.moves.length, 0, 'receiving a notice never navigates');
  assert.deepEqual(h.reads(), [], 'or marks it read');
  // Completion and loyalty share a booking but are two notices.
  assert.equal(h.notices.getState().notifications.length, 2);
  assert.equal(h.notices.getState().unreadCount, 2);
  h.tap(points.push);
  h.tap(points.push, 'second delivery');
  assert.equal(opened(h.moves).length, 1);
});

test('on an open Rewards sheet the next notice refreshes the first page without a second sheet', async () => {
  const h = app({ reply: { history: call => pageOf(call.page, 12) } });
  h.tap(points.push);
  await h.arrive();
  const next = nodes(await h.profile()).find(n => n.props?.onPress && text(n) === 'Next');
  next.props.onPress();
  assert.match(text(await h.profile()), /2 of 2/);
  h.answers.summary = summaryOf({ balance: 150, completedCount: 4 });
  h.tap(bonusPoints.push);
  const tree = await h.arrive();
  assert.ok(isOpen(tree));
  assert.match(text(tree), /150 points .*1 of 2/);
  assert.equal(h.count(SUMMARY), 2);
  assert.deepEqual(h.calls.filter(call => call.url === HISTORY).map(call => call.page), [1, 2, 1]);
  // The same again while already on the first page.
  h.tap({ ...points.push, notificationId: 'c'.repeat(24) });
  assert.ok(isOpen(await h.arrive()));
  assert.deepEqual([h.count(SUMMARY), h.count(HISTORY)], [3, 4]);
});

test('a used notice does not reopen Rewards, but tapping it again does', async () => {
  const h = app({ reply: { rows: [points.row], unread: 1 } });
  await h.tapRow(points);
  const first = h.moves.at(-1);
  labelled(await h.arrive(), /^Close rewards$/).props.onPress();
  assert.ok(!isOpen(await h.profile()));
  assert.ok(!h.params().openRewards && !h.params().loyaltyNotice, 'used params are cleared');
  h.leaveProfile();
  assert.ok(!isOpen(await h.showProfile()), 'coming back');
  h.remountProfile();
  assert.ok(!isOpen(await h.arrive(first)), 'a remounted navigator hands over the old params');
  await h.tapRow(points);
  assert.equal(opened(h.moves).length, 2);
  assert.ok(isOpen(await h.arrive()));
});

test('opening from the inbox or a deeper profile screen returns to the existing screens', () => {
  const step = (names, params) => {
    const router = StackRouter({});
    const options = { routeNames: ['CustomerTabs', 'Notifications', 'CustomerProfile', 'EditCustomerProfile'], routeParamList: {}, routeGetIdList: {} };
    const state = router.getRehydratedState({ routes: names.map(name => ({ name })), index: names.length - 1 }, options);
    // The library passes screen, params and pop on in the same way.
    return router.getStateForAction(state, { type: 'NAVIGATE',
      payload: { name: params.screen, params: params.params, pop: params.pop } }, options).routes.map(route => route.name);
  };
  const [, tabs] = app().route(points.push);
  assert.deepEqual(step(['CustomerTabs', 'Notifications'], tabs), ['CustomerTabs']);
  assert.deepEqual(step(['CustomerProfile', 'EditCustomerProfile'], tabs.params.params), ['CustomerProfile']);
});

test('unsaved profile edits are kept until the customer chooses to leave them', async () => {
  const ways = { push: async h => h.tap(points.push), inbox: h => h.tapRow(points) };
  for (const [way, open] of Object.entries(ways)) {
    const h = app({ user: { ...CUSTOMER, name: 'Sara' }, reply: { rows: [points.row], unread: 1 } });
    await h.edit('Sara Khan');
    await open(h);
    assert.deepEqual([h.moves.length, h.alerts.length], [0, 1], way);
    h.events.state?.();
    assert.equal(h.alerts.length, 1, 'asked once');
    h.answer('Keep editing');
    h.events.state();
    assert.equal(await h.edit(), 'Sara Khan');
    assert.deepEqual([h.moves.length, h.reads().length], [0, 0], 'still unread in the inbox');
    // The notice is still there to open.
    await h.tapRow(points);
    h.answer('Open Rewards');
    h.closeEditor();
    assert.equal(opened(h.moves).length, 1);
    assert.deepEqual(h.reads(), []);
    assert.ok(isOpen(await h.arrive()));
    assert.equal(h.reads().length, 1);
  }
});

test('a form with nothing to lose, and other notices, are never held up', async () => {
  for (const name of [undefined, ' Sara ']) {
    const h = app({ user: { ...CUSTOMER, name: 'Sara' } });
    await h.edit(name);
    h.tap(points.push);
    assert.deepEqual([h.alerts.length, opened(h.moves).length], [0, 1]);
  }
  const h = app({ user: { ...CUSTOMER, name: 'Sara' } });
  await h.edit('Sara Khan');
  h.tap(completedGeneric.push);
  assert.deepEqual([h.alerts.length, h.moves.length], [0, 1], 'the inbox opens above the form');
  h.closeEditor();
  h.tap(points.push);
  assert.deepEqual([h.alerts.length, h.moves.length], [0, 2], 'a closed form asks nothing');
});

test('logout, another account or a lost role while the question is open leads nowhere', async () => {
  for (const next of [{ user: null, token: null, isAuthenticated: false }, { user: { _id: ids.otherAccount, roles: ['CUSTOMER'] } }, { user: withRoles('BARBER') }]) {
    for (const way of ['push', 'inbox']) {
      const h = app({ user: { ...CUSTOMER, name: 'Sara' }, reply: { rows: [points.row] } });
      await h.edit('Sara Khan');
      if (way === 'push') h.tap(points.push); else await h.tapRow(points);
      assert.equal(h.alerts.length, 1);
      h.sign(next);
      h.answer('Open Rewards');
      assert.deepEqual([h.moves.length, h.reads().length], [0, 0]);
    }
  }
});

test('a save that finishes after the form was left does not move the customer back', async () => {
  for (const left of [false, true]) {
    const h = app({ user: { ...CUSTOMER, name: 'Sara', phone: '03000000000' } });
    await h.edit('Sara Khan');
    pressText(await h.editor(), 'Save Changes').props.onPress();
    if (left) h.closeEditor();
    h.saves[0].resolve({ name: 'Sara Khan' });
    await tick();
    assert.equal(h.backs.length, left ? 0 : 1);
  }
});

// ---------- C. accounts and roles ----------
test('a customer notice opens the customer side of an account that is also owner or barber', async () => {
  for (const [role, home] of [['SALON_OWNER', 'Owner'], ['BARBER', 'Barber']]) {
    const h = app({ user: withRoles('CUSTOMER', role), home, reply: { rows: [points.row], unread: 1 } });
    h.tap(points.push);
    await h.tapRow(points);
    assert.equal(opened(h.moves).length, 2, home);
    assert.ok(isOpen(await h.arrive()));
    // A notice that names no side never guesses the customer side.
    assert.deepEqual(h.route({ ...points.push, recipientRole: undefined }, undefined, { currentRole: role }), inboxOf(home));
  }
});

test('logout, another account and a lost role each drop a waiting notice', () => {
  const drops = {
    logout: h => { h.guest(); h.restore(); },
    'another account': h => h.sign({ user: { _id: ids.otherAccount, roles: ['CUSTOMER'] } }),
    'lost role': h => h.sign({ user: withRoles('BARBER') }),
  };
  for (const [name, act] of Object.entries(drops)) {
    const h = app();
    h.nav.ready = false;
    h.tap(points.push);
    act(h);
    h.nav.ready = true;
    h.events.ready();
    assert.deepEqual(h.moves, [], name);
  }
  const kept = app();
  kept.nav.ready = false;
  kept.tap(points.push);
  kept.sign({ token: 'tokB' });
  kept.nav.ready = true;
  kept.events.ready();
  assert.equal(opened(kept.moves).length, 1, 'a refreshed token keeps it');
});

test('the profile checks the account and role again before it opens Rewards', async () => {
  const changes = [{ user: { _id: ids.otherAccount, roles: ['CUSTOMER'] } }, { user: withRoles('BARBER') }, { token: null, isAuthenticated: false }];
  for (const next of changes) {
    const h = app({ reply: { rows: [points.row] } });
    h.tap(points.push);
    h.sign(next);
    assert.ok(!isOpen(await h.arrive()));
    assert.ok(!h.params().openRewards);
    assert.equal(h.count(HISTORY), 0);
    assert.deepEqual(h.reads(), []);
  }
});

test('a late balance never reaches the next account, and a refreshed token does not lose it', async () => {
  const h = app({ reply: { summary: 'hold', history: 'hold' } });
  h.tap(points.push);
  assert.ok(isOpen(await h.arrive()));
  const [late] = h.calls.filter(call => call.url === SUMMARY);
  h.sign({ user: { _id: ids.otherAccount, roles: ['CUSTOMER'] }, token: 'tokB' });
  late.resolve({ data: summaryOf({ balance: 999 }) });
  const other = await h.profile();
  assert.ok(!isOpen(other));
  assert.doesNotMatch(text(other), /999/);

  const same = app({ reply: { summary: 'hold' } });
  same.tap(points.push);
  await same.arrive();
  same.sign({ token: 'tokB' });
  same.calls.find(call => call.url === SUMMARY).resolve({ data: copy(rewards) });
  assert.match(text(await same.profile()), /115 points/);
});

// ---------- D. rewards ----------
test('the award in a notice is never added to or shown as the balance', async () => {
  for (const [event, balance] of [[points, 40], [bonusPoints, 0]]) {
    const h = app({ reply: { rows: [event.row], summary: summaryOf({ balance: 100 }), history: pageOf(1, 0) } });
    await h.showProfile();
    h.answers.summary = summaryOf({ balance, redeemablePoints: 0 });
    await h.tapRow(event);
    const tree = await h.arrive();
    assert.match(text(tree), new RegExp(`POINTS BALANCE ${balance} points`));
    assert.doesNotMatch(text(tree), /\b(15|35|100|115|135) points/);
  }
});

test('a slow or failed refresh shows loading, then a retry, and never a zero', async () => {
  const h = app({ reply: { summary: 'hold', history: 'hold' } });
  h.tap(points.push);
  let tree = await h.arrive();
  assert.deepEqual(all(tree, 'ActivityIndicator').map(n => n.props.accessibilityLabel), ['Loading balance', 'Loading history']);
  assert.doesNotMatch(text(tree), /\b0 points|No points activity/);
  h.calls.filter(call => call.url !== undefined && call.url.startsWith(SUMMARY)).forEach(call => call.reject(errors.server));
  tree = await h.profile();
  assert.doesNotMatch(text(tree), /\b0 points|No points activity/);
  h.answers.summary = rewards;
  labelled(tree, /^Retry balance$/).props.onPress();
  tree = await h.profile();
  assert.match(text(tree), /POINTS BALANCE 115 points/);
  assert.ok(labelled(tree, /^Retry history$/), 'the balance does not hide the history error');
  h.answers.history = rewardsHistory;
  labelled(tree, /^Retry history$/).props.onPress();
  assert.match(text(await h.profile()), /Visit completed .*Balance 115/);
  assert.deepEqual([h.count(SUMMARY), h.count(HISTORY)], [2, 2]);
});

test('an older reply cannot replace the refresh started by a notice', async () => {
  const h = app({ reply: { summary: 'hold' } });
  await h.showProfile();
  h.tap(points.push);
  await h.arrive();
  const [old, fresh] = h.calls.filter(call => call.url === SUMMARY);
  assert.ok(fresh, 'a request sent before the tap may predate the award');
  fresh.resolve({ data: copy(rewards) });
  old.resolve({ data: summaryOf({ balance: 100 }) });
  assert.match(text(await h.profile()), /POINTS BALANCE 115 points/);
});

test('Rewards opens the same with redemption on', async () => {
  const h = app({ redemption: true });
  h.tap(points.push);
  assert.ok(isOpen(await h.arrive()));
  const off = app({ redemption: true, flag: false });
  assert.deepEqual(off.route(points.push), inboxOf('Customer'));
});

// ---------- E. compatibility ----------
test('completion stays a booking notice, with or without points, in both modes', () => {
  for (const flag of [false, true]) {
    const h = app({ flag });
    for (const event of [completedLegacy, completedGeneric, completedUnpaid]) {
      for (const data of [event.row, event.push]) {
        const [root, params] = h.route(data);
        assert.deepEqual([root, params.screen, params.params.appointment.bookingId], ['Customer', 'Notifications', event.row.bookingId]);
      }
    }
    assert.deepEqual(h.route(unknownType.push), inboxOf('Customer'));
    for (const type of ['REVIEW_REQUESTED', 'REVIEW_NEGATIVE']) assert.deepEqual(h.route({ ...points.push, type }), inboxOf('Customer'));
  }
});

test('a completion shows its own words and never makes a loyalty notice', async () => {
  const h = app({ reply: { rows: [completedUnpaid.row] } });
  h.receive(completedUnpaid);
  h.receive(completedLegacy);
  const [list] = all(await h.inbox(), 'FlatList');
  assert.equal(h.notices.getState().notifications.some(row => row.type === 'LOYALTY_EARNED'), false);
  assert.match(text(list.props.renderItem({ item: completedUnpaid.row })), /still unpaid, so no loyalty points were added/);
  assert.equal(h.moves.length, 0);
});

test('with m7Notices off a loyalty notice keeps the plain inbox and its old icon', async () => {
  const h = app({ flag: false, reply: { rows: [points.row], unread: 1 } });
  h.tap(points.push);
  assert.deepEqual(h.moves, [inboxOf('Customer')]);
  const [list] = all(await h.inbox(), 'FlatList');
  assert.equal(icon(list.props.renderItem({ item: points.row }), 'notifications-outline').length, 1);
  await h.tapRow(points);
  assert.equal(h.moves.length, 1);
  assert.equal(h.count(SUMMARY), 0);
  assert.equal(h.reads().length, 1, 'as before, a plain notice is read when tapped');
});

test('a push marks its own row only: not a later delivery, not one missing from the inbox', async () => {
  const cases = [
    [[points.row], 1], [[], 0], [[{ ...points.row, sentAt: '2026-12-22T11:00:00.000Z' }], 0],
    [[{ ...points.row, bookingId: ids.otherBooking }], 0], [[{ ...points.row, userId: ids.otherAccount }], 0],
    [[{ ...points.row, isRead: true }], 0],
  ];
  for (const [rows, marked] of cases) {
    const h = app({ reply: { rows } });
    h.tap(points.push);
    assert.ok(isOpen(await h.arrive()));
    assert.equal(h.reads().length, marked, JSON.stringify(rows[0]));
  }
});

test('a failed read receipt keeps the notice unread and Rewards open', async () => {
  const h = app({ reply: { rows: [points.row, completedGeneric.row], unread: 2, read: errors.network } });
  await h.tapRow(points);
  assert.ok(isOpen(await h.arrive()));
  const { notifications, unreadCount: badge } = h.notices.getState();
  assert.deepEqual([notifications.length, notifications.filter(row => row.isRead).length, badge], [2, 0, 2]);
  h.answers.read = null;
  h.answers.unread = 1;
  await h.tapRow(points);
  await h.arrive();
  assert.deepEqual([h.notices.getState().notifications.find(row => row.isRead)._id, h.notices.getState().unreadCount], [points.row._id, 1]);
});
