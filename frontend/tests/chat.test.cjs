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

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const rules = loader()('utils/chatRules');

// ---------- rules ----------
test('tabs follow the server: confirmed upcoming, completed read-only, unreadable hidden', () => {
  assert.equal(rules.chatTab({ canRead: true, bookingId: { status: 'CONFIRMED' } }), 'UPCOMING');
  assert.equal(rules.chatTab({ canRead: true, bookingId: { status: 'COMPLETED' } }), 'COMPLETED');
  for (const status of ['IN_PROGRESS', 'CANCELLED', 'NO_SHOW']) {
    assert.equal(rules.chatTab({ canRead: false, bookingId: { status } }), null, status);
  }
  assert.equal(rules.chatTab(null), null);
});

test('only the booking customer sees the appointment code', () => {
  const details = { appointmentCode: 'TRM-1', customer: { _id: 'cust' }, barber: { _id: 'barb' } };
  assert.equal(rules.visibleCode(details, 'cust'), 'TRM-1');
  assert.equal(rules.visibleCode(details, 'barb'), null);
  assert.equal(rules.visibleCode(details, null), null);
  assert.equal(rules.visibleCode({ ...details, customer: 'cust' }, 'cust'), 'TRM-1');
});

test('search covers name and last message, never the appointment code', () => {
  const item = { participants: [{ _id: 'me', name: 'Me' }, { _id: 'b', name: 'Ali Barber' }],
    lastMessage: 'See you at 5', bookingId: { appointmentCode: 'SECRET1' } };
  assert.equal(rules.matchesSearch(item, 'me', 'ali'), true);
  assert.equal(rules.matchesSearch(item, 'me', 'see you'), true);
  assert.equal(rules.matchesSearch(item, 'me', 'secret1'), false);
  assert.equal(rules.matchesSearch(item, 'me', 'me'), false, 'the signed-in user is not the other person');
  assert.equal(rules.matchesSearch(item, 'me', '  '), true);
});

test('older pages are merged oldest first without duplicates', () => {
  const merged = rules.mergeOlder([{ _id: '3' }, { _id: '4' }], [{ _id: '1' }, { _id: '2' }, { _id: '3' }]);
  assert.deepEqual(merged.map(m => m._id), ['1', '2', '3', '4']);
  assert.equal(rules.hasOlder({ page: 1, totalPages: 2 }), true);
  assert.equal(rules.hasOlder({ page: 2, totalPages: 2 }), false);
  assert.equal(rules.hasOlder(null), false);
});

test('booking changes that move or close a chat are recognised', () => {
  for (const type of ['BOOKING_SUBSTITUTED', 'BOOKING_REASSIGNED', 'BOOKING_ASSIGNED', 'BOOKING_CANCELLED',
    'BOOKING_CANCELLED_BY_SALON', 'BOOKING_COMPLETED', 'BOOKING_NO_SHOW', 'BOOKING_CONFIRMED']) {
    assert.equal(rules.changesChat(type), true, type);
  }
  assert.equal(rules.changesChat('BREAK_OVER'), false);
  assert.equal(rules.changesChat(undefined), false);
});

// ---------- store ----------
function chatStore(service = {}) {
  let listener = () => {};
  let state = { token: 'tokA', user: { _id: 'A' } };
  const auth = select => select(state);
  auth.getState = () => state;
  auth.subscribe = fn => { listener = fn; return () => {}; };
  const sign = next => { const previous = state; state = next; listener(state, previous); };
  const calls = [];
  const deferred = {};
  const api = new Proxy({}, { get: (_, name) => (name === 'then' ? undefined : async (...args) => {
    calls.push([name, ...args]);
    if (service[name]) return service[name](...args);
    return { success: true, data: {} };
  }) });
  const store = loader({ './useAuthStore': auth,
    '../services/chatService': { __esModule: true, default: api } })('store/useChatStore').default;
  return { store, s: store.getState, calls, sign, deferred, setAuth: next => { state = next; } };
}
const gate = () => { let open; const promise = new Promise(resolve => { open = resolve; }); return { promise, open }; };

test('a late history reply for a closed chat never replaces the open one', async () => {
  const slow = gate();
  const c = chatStore({ getMessages: async id => (id === 'A1' ? slow.promise : { data: { messages: [{ _id: 'b' }],
    pagination: { page: 1, totalPages: 1 } } }) });
  const first = c.s().fetchMessages('A1');
  await c.s().fetchMessages('B2');
  slow.open({ data: { messages: [{ _id: 'a' }], pagination: { page: 1, totalPages: 1 } } });
  await first;
  assert.equal(c.s().activeBookingId, 'B2');
  assert.deepEqual(c.s().messages.map(m => m._id), ['b']);
});

test('another account never sees the previous inbox, even from a late reply', async () => {
  const slow = gate();
  const c = chatStore({ getMyConversations: () => slow.promise });
  const pending = c.s().fetchMyConversations();
  c.sign({ token: 'tokB', user: { _id: 'B' } });
  slow.open({ data: [{ _id: 'conv', unreadCount: 3 }] });
  await pending;
  assert.deepEqual(c.s().conversations, []);
});

test('signing out clears the inbox and the open chat', async () => {
  const c = chatStore({ getMyConversations: async () => ({ data: [{ _id: 'x', unreadCount: 1 }] }),
    getMessages: async () => ({ data: { messages: [{ _id: 'm' }], pagination: null } }) });
  await c.s().fetchMyConversations();
  await c.s().fetchMessages('A1');
  c.sign({ token: null, user: null });
  assert.deepEqual(c.s().conversations, []);
  assert.deepEqual(c.s().messages, []);
  assert.equal(c.s().activeBookingId, null);
});

test('a refreshed access token keeps a valid reply', async () => {
  const slow = gate();
  const c = chatStore({ getMyConversations: () => slow.promise });
  const pending = c.s().fetchMyConversations();
  c.setAuth({ token: 'tokA2', user: { _id: 'A' } });
  slow.open({ data: [{ _id: 'conv' }] });
  await pending;
  assert.equal(c.s().conversations.length, 1);
});

test('a failed read receipt does not hide the conversation', async () => {
  const c = chatStore({ markAsRead: async () => { throw new Error('offline'); } });
  await c.s().fetchMessages('A1');
  const result = await c.s().markAsRead('A1');
  assert.equal(result.success, false);
  assert.equal(c.s().chatError, null);
});

test('a send refused because the booking changed rereads access instead of failing the chat', async () => {
  const refused = Object.assign(new Error('x'), { response: { data: { error: { code: 'CHAT_ACCESS_DENIED',
    message: 'You are not a participant of this booking' } } } });
  const c = chatStore({
    sendMessage: async () => { throw refused; },
    getChatAccess: async () => ({ data: { bookingId: 'A1', canRead: false, canSend: false, reason: 'NOT_PARTICIPANT' } }),
  });
  await c.s().fetchMessages('A1');
  const result = await c.s().sendMessage('A1', { text: 'hi' });
  assert.equal(result.accessChanged, true);
  assert.equal(c.s().chatError, null);
  assert.equal(c.s().chatAccess.reason, 'NOT_PARTICIPANT');
  assert.equal(c.calls.filter(x => x[0] === 'getBookingDetails').length, 0, 'no details for a locked chat');
});

test('an ordinary send failure keeps the chat and reports the error', async () => {
  const c = chatStore({ sendMessage: async () => { throw new Error('Network Error'); } });
  await c.s().fetchMessages('A1');
  const result = await c.s().sendMessage('A1', { text: 'hi' });
  assert.equal(result.success, false);
  assert.equal(result.accessChanged, undefined);
  assert.equal(c.s().chatError, null);
  assert.equal(c.s().sendingMessage, false);
});

test('earlier messages load the next page once and keep order', async () => {
  const c = chatStore({ getMessages: async (id, params) => (params.page === 2
    ? { data: { messages: [{ _id: '1' }, { _id: '2' }], pagination: { page: 2, limit: 30, totalPages: 2 } } }
    : { data: { messages: [{ _id: '3' }], pagination: { page: 1, limit: 30, totalPages: 2 } } }) });
  await c.s().fetchMessages('A1');
  await Promise.all([c.s().fetchOlderMessages('A1'), c.s().fetchOlderMessages('A1')]);
  assert.deepEqual(c.s().messages.map(m => m._id), ['1', '2', '3']);
  assert.equal(c.calls.filter(x => x[0] === 'getMessages').length, 2);
  assert.deepEqual(c.calls[1][2], { page: 2, limit: 30 });
});

test('closing an older chat does not clear the one now open', async () => {
  const c = chatStore({ getMessages: async () => ({ data: { messages: [{ _id: 'b' }], pagination: null } }) });
  await c.s().fetchMessages('B2');
  c.s().clearActiveChat('A1');
  assert.equal(c.s().activeBookingId, 'B2');
  c.s().clearActiveChat('B2');
  assert.equal(c.s().activeBookingId, null);
});

// ---------- live refresh ----------
test('a substitution notice refreshes the inbox and rechecks the open chat once', async () => {
  const handlers = {};
  const socket = { on: (name, fn) => { handlers[name] = fn; }, off() {} };
  const done = [];
  const state = { conversations: [], activeBookingId: 'A1',
    fetchMyConversations: () => done.push('inbox'), recheckChat: id => done.push('recheck:' + id) };
  const store = select => select(state);
  store.getState = () => state;
  const react = { __esModule: true, useEffect: fn => { fn(); } };
  react.default = react;
  const hook = loader({ react, '@react-navigation/native': { getFocusedRouteNameFromRoute: () => null },
    '../services/barberSocket': { getBarberSocket: () => socket }, '../store/useChatStore': store })('hooks/useUnreadChats').default;
  hook();
  done.length = 0;
  handlers.new_notification({ success: true, data: { type: 'BOOKING_REASSIGNED', bookingId: 'A1' } });
  handlers['booking:status-changed']({ bookingId: 'A1', status: 'IN_PROGRESS' });
  handlers.new_notification({ success: true, data: { type: 'BREAK_OVER', bookingId: 'A1' } });
  await wait(350);
  assert.deepEqual(done, ['inbox', 'recheck:A1']);
});

test('a change to another booking refreshes the inbox but not the open chat', async () => {
  const handlers = {};
  const socket = { on: (name, fn) => { handlers[name] = fn; }, off() {} };
  const done = [];
  const state = { conversations: [], activeBookingId: 'A1',
    fetchMyConversations: () => done.push('inbox'), recheckChat: id => done.push('recheck:' + id) };
  const store = select => select(state);
  store.getState = () => state;
  const react = { __esModule: true, useEffect: fn => { fn(); } };
  react.default = react;
  loader({ react, '@react-navigation/native': { getFocusedRouteNameFromRoute: () => null },
    '../services/barberSocket': { getBarberSocket: () => socket }, '../store/useChatStore': store })('hooks/useUnreadChats').default();
  done.length = 0;
  handlers.new_notification({ success: true, data: { type: 'BOOKING_CANCELLED', bookingId: 'Z9' } });
  await wait(350);
  assert.deepEqual(done, ['inbox']);
});

// ---------- final review ----------
test('a tab needs an exact readable server status; anything else is hidden', () => {
  const tab = (canRead, status) => rules.chatTab({ canRead, bookingId: { status } });
  assert.equal(tab(true, 'CONFIRMED'), 'UPCOMING');
  assert.equal(tab(true, 'COMPLETED'), 'COMPLETED');
  for (const status of ['PENDING_BARBER', 'IN_PROGRESS', 'CANCELLED', 'NO_SHOW', 'EXPIRED', 'confirmed', '', null, undefined, 1, {}]) {
    assert.equal(tab(true, status), null, String(status));
  }
  for (const canRead of [false, undefined, null, 'true', 1]) {
    assert.equal(tab(canRead, 'CONFIRMED'), null, String(canRead));
    assert.equal(tab(canRead, 'COMPLETED'), null, String(canRead));
  }
  assert.equal(rules.chatTab({ canRead: true }), null);
  assert.equal(rules.chatTab({ canRead: true, bookingId: null }), null);
  assert.equal(rules.chatTab({ canRead: true, bookingId: 'a1' }), null);
});

test('an older page is deduplicated against itself and keeps the server order', () => {
  const ids = (a, b) => rules.mergeOlder(a, b).map(m => m._id);
  assert.deepEqual(ids([{ _id: '4' }, { _id: '5' }],
    [{ _id: '1' }, { _id: '2' }, { _id: '2' }, { _id: '3' }, { _id: '1' }, { _id: '4' }]), ['1', '2', '3', '4', '5']);
  assert.deepEqual(ids([], [{ _id: '1' }, { _id: '1' }]), ['1']);
  assert.deepEqual(ids(null, [{ _id: '1' }, {}, null]), ['1']);
  assert.deepEqual(ids([{ _id: '9' }], null), ['9']);
});

// A small React: state, refs, memo and effects of one component.
function runtime() {
  const slots = [], cleanups = [];
  let index = 0, effects = [];
  const changed = (a, b) => !a || !b || b.some((d, i) => d !== a[i]);
  const react = {
    __esModule: true,
    createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
    Fragment: 'Fragment',
    useState(initial) {
      const i = index++;
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial;
      return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; }];
    },
    useRef(value) { return react.useState({ current: value })[0]; },
    useMemo(fn, deps) {
      const i = index++;
      if (!slots[i] || changed(slots[i].deps, deps)) slots[i] = { deps, value: fn() };
      return slots[i].value;
    },
    useEffect(fn, deps) {
      const i = index++;
      if (!slots[i] || changed(slots[i], deps)) {
        slots[i] = deps;
        effects.push(() => { cleanups[i]?.(); cleanups[i] = fn(); });
      }
    },
  };
  react.default = react;
  return { react, unmount: () => cleanups.forEach(fn => fn?.()), render: fn => {
    index = 0;
    const tree = fn();
    effects.splice(0).forEach(run => run());
    return tree;
  } };
}
const nodes = node => (Array.isArray(node) ? node.flatMap(nodes) : node?.props ? [node, ...nodes(node.props.children)] : []);
const text = node => (Array.isArray(node) ? node.map(text).join('') : ['string', 'number'].includes(typeof node) ? String(node)
  : node?.props ? text(node.props.children) : '');
const ticks = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };

function fakeSocket(connected = true) {
  const handlers = {}, sent = [];
  return { connected, sent, handlers,
    on(name, fn) { (handlers[name] ||= []).push(fn); },
    off(name, fn) { handlers[name] = (handlers[name] || []).filter(h => h !== fn); },
    emit(name, data) { sent.push([name, data?.bookingId]); },
    fire(name, data) { [...(handlers[name] || [])].forEach(fn => fn(data)); } };
}
function harness(service = {}, socket = fakeSocket(), user = { _id: 'A' }) {
  let state = { token: 'tokA', user };
  let listener = () => {};
  const auth = select => (select ? select(state) : state);
  auth.getState = () => state;
  auth.subscribe = fn => { listener = fn; return () => {}; };
  const calls = [];
  const api = new Proxy({}, { get: (_, name) => (name === 'then' ? undefined : async (...args) => {
    calls.push([name, ...args]);
    return service[name] ? service[name](...args) : { success: true, data: {} };
  }) });
  // Screens call the store without a selector; plain zustand needs a real React for that.
  const zustand = { create: make => {
    let value;
    const get = () => value;
    const set = next => { value = { ...value, ...(typeof next === 'function' ? next(value) : next) }; };
    value = make(set, get);
    return Object.assign(select => (select ? select(value) : value), { getState: get, setState: set });
  } };
  const current = {};
  const react = new Proxy({}, { get: (_, key) => (key === '__esModule' ? true : key === 'default' ? react : current.react[key]) });
  const load = loader({ react, zustand, '../services/chatService': { __esModule: true, default: api },
    '../services/barberSocket': { getBarberSocket: () => socket },
    '../../../services/barberSocket': { getBarberSocket: () => socket },
    'store/useAuthStore': { __esModule: true, default: auth },
    '@react-navigation/native': { getFocusedRouteNameFromRoute: () => null },
    '@expo/vector-icons': { Ionicons: 'Icon', MaterialCommunityIcons: 'Icon' },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'react-native': { Platform: { OS: 'android' }, StyleSheet: { create: s => s, absoluteFillObject: {} },
      ...Object.fromEntries('View Text Image FlatList Pressable TouchableOpacity StatusBar TextInput KeyboardAvoidingView ActivityIndicator Modal ScrollView'
        .split(' ').map(k => [k, k])) } });
  const store = load('store/useChatStore').default;
  const mount = (name, props) => {
    const view = runtime();
    const Component = load(name).default;
    const render = () => { current.react = view.react; return view.render(() => Component(props)); };
    return { render, unmount: view.unmount };
  };
  return { mount, store, s: store.getState, calls, socket,
    sign: next => { const previous = state; state = next; listener(state, previous); } };
}
const count = (h, name) => h.calls.filter(c => c[0] === name).length;
const HOOK = 'hooks/useUnreadChats', LIST = 'screens/shared/chat/ChatListScreen', CHAT = 'screens/shared/chat/ChatScreen';
const notice = (type, bookingId) => ({ success: true, data: { type, ...(bookingId && { bookingId }) } });
const openAccess = { bookingId: 'A1', canRead: true, canSend: true, bookingStatus: 'CONFIRMED' };
const conv = (id, status, extra = {}) => ({ _id: 'c' + id, canRead: ['CONFIRMED', 'COMPLETED'].includes(status),
  canSend: status === 'CONFIRMED', unreadCount: 0, lastMessage: 'hello ' + id, participants: [{ _id: 'A', name: 'Me' }, { _id: 'x' + id, name: 'Person ' + id }],
  bookingId: { _id: id, status, appointmentCode: 'CODE-' + id }, ...extra });

for (const [name, events, rechecks] of [
  ['the open chat first, another booking right after', [['BOOKING_REASSIGNED', 'A1'], ['BOOKING_CANCELLED', 'Z9']], 1],
  ['the open chat between two others', [['BOOKING_CANCELLED', 'Z8'], ['BOOKING_SUBSTITUTED', 'A1'], ['BOOKING_CANCELLED', 'Z9']], 1],
  ['an event without a booking, then another booking', [['BOOKING_CANCELLED', null], ['BOOKING_CANCELLED', 'Z9']], 1],
  ['the open chat twice', [['BOOKING_SUBSTITUTED', 'A1'], ['BOOKING_CANCELLED', 'A1']], 1],
  ['only other bookings', [['BOOKING_CANCELLED', 'Z8'], ['BOOKING_CANCELLED', 'Z9']], 0],
]) test('events in one debounce window: ' + name, async () => {
  const h = harness();
  h.mount(HOOK).render();
  h.store.setState({ activeBookingId: 'A1' });
  await ticks();
  h.calls.length = 0;
  events.forEach(([type, id]) => h.socket.fire('new_notification', notice(type, id)));
  await wait(350);
  await ticks();
  assert.equal(count(h, 'getMyConversations'), 1);
  assert.equal(count(h, 'getChatAccess'), rechecks);
  // The window starts empty again: an old ID is not rechecked by a later event.
  h.calls.length = 0;
  h.socket.fire('new_notification', notice('BOOKING_CANCELLED', 'Z7'));
  await wait(350);
  assert.equal(count(h, 'getChatAccess'), 0);
});

test('closing the tabs or changing account drops the collected events', async () => {
  const h = harness();
  const tabs = h.mount(HOOK);
  tabs.render();
  await ticks();
  h.calls.length = 0;
  h.socket.fire('new_notification', notice('BOOKING_CANCELLED', 'A1'));
  tabs.unmount();
  await wait(350);
  assert.equal(h.calls.length, 0);
  assert.equal(Object.values(h.socket.handlers).flat().length, 0);

  const g = harness();
  g.mount(HOOK).render();
  g.store.setState({ activeBookingId: 'A1' });
  g.socket.fire('new_notification', notice('BOOKING_CANCELLED', 'A1'));
  g.sign({ token: 'tokB', user: { _id: 'B' } });
  g.calls.length = 0;
  await wait(350);
  assert.equal(count(g, 'getChatAccess'), 0);
});

test('the tab badge counts only conversations the inbox shows', async () => {
  const h = harness({ getMyConversations: async () => ({ data: [conv('A1', 'CONFIRMED', { unreadCount: 2 }),
    conv('A2', 'COMPLETED', { unreadCount: 1 }), conv('A3', undefined, { canRead: true, unreadCount: 4 }),
    conv('A4', 'CANCELLED', { unreadCount: 5 })] }) });
  const tabs = h.mount(HOOK);
  tabs.render();
  await ticks();
  assert.equal(tabs.render(), 3);
});

test('one new message adds one unread while the inbox is mounted, and none for the open chat', async () => {
  const h = harness({ getMyConversations: async () => ({ data: [conv('A1', 'CONFIRMED')] }) });
  h.mount(HOOK).render();
  h.mount(LIST, { navigation: { addListener: () => () => {} } }).render();
  await ticks();
  const message = { bookingId: 'A1', message: { _id: 'm1', text: 'hi', createdAt: '2026-12-19T10:00:00Z' } };
  h.socket.fire('new_message_notification', message);
  assert.equal(h.s().conversations[0].unreadCount, 1);
  h.store.setState({ activeBookingId: 'A1' });
  h.socket.fire('new_message_notification', message);
  assert.equal(h.s().conversations[0].unreadCount, 1);
});

test('a barber switches between Upcoming and Completed, with no appointment codes', async () => {
  const h = harness({ getMyConversations: async () => ({ data: [conv('A1', 'CONFIRMED'), conv('A2', 'COMPLETED', { unreadCount: 2 }),
    conv('A3', 'IN_PROGRESS'), conv('A4', 'CANCELLED')] }) }, fakeSocket(), { _id: 'A', roles: ['BARBER'] });
  const opened = [];
  const list = h.mount(LIST, { navigation: { addListener: () => () => {}, navigate: (...args) => opened.push(args) } });
  list.render();
  await ticks();
  const shown = () => nodes(list.render()).find(n => n.type === 'FlatList').props;
  const press = label => {
    const tab = nodes(list.render()).find(n => n.type?.name === 'SegmentedTabs');
    const bar = runtime().render(() => tab.type(tab.props));
    nodes(bar).find(n => n.type === 'Pressable' && text(n).startsWith(label)).props.onPress();
  };
  assert.deepEqual(shown().data.map(c => c.bookingId._id), ['A1']);
  press('Completed');
  assert.deepEqual(shown().data.map(c => c.bookingId._id), ['A2']);
  const row = shown().renderItem({ item: shown().data[0] });
  assert.doesNotMatch(text(row), /CODE-/);
  assert.match(text(row), /Person A2/);
  row.props.onPress();
  assert.deepEqual(opened, [['ChatScreen', { bookingId: 'A2' }]]);
  press('Upcoming');
  assert.deepEqual(shown().data.map(c => c.bookingId._id), ['A1']);
});

const history = { getChatAccess: async () => ({ data: openAccess }),
  getMyConversations: async () => ({ data: [conv('A1', 'CONFIRMED')] }),
  getBookingDetails: async () => ({ data: { bookingId: 'A1', appointmentCode: 'TRM-1', status: 'CONFIRMED',
    customer: { _id: 'A', name: 'Cust' }, barber: { _id: 'xA1', name: 'Barb' } } }) };
async function openChat(service, user) {
  const h = harness({ ...history, ...service }, fakeSocket(), user);
  const view = h.mount(CHAT, { route: { params: { bookingId: 'A1' } }, navigation: { goBack() {} } });
  view.render();
  await ticks();
  view.render();
  await ticks();
  return { ...h, view };
}
const page = (ids, total = 1, n = 1) => ({ data: { messages: ids.map(_id => ({ _id, text: 't' + _id, senderId: 'xA1' })),
  pagination: { page: n, limit: 30, totalPages: total } } });

test('a reconnect rejoins the room and adds the missed messages without losing older ones', async () => {
  let ids = ['2', '3'];
  const c = await openChat({ getMessages: async (_, params) => (params.page === 2 ? page(['1'], 2, 2) : page(ids, 2)) });
  await c.s().fetchOlderMessages('A1');
  ids = ['2', '3', '4', '5'];
  c.socket.sent.length = 0;
  c.s().addMessage('A1', { _id: '5' });
  c.socket.fire('connect');
  await ticks();
  assert.deepEqual(c.socket.sent, [['join_booking_chat', 'A1']]);
  assert.deepEqual(c.s().messages.map(m => m._id), ['1', '2', '3', '4', '5']);
  assert.equal(c.s().pagination.page, 2, 'earlier pages stay loaded');
  assert.equal(c.s().chatLoading, false);
});

test('a gap longer than one page restarts from the newest page', async () => {
  let ids = ['1', '2'];
  const c = await openChat({ getMessages: async () => page(ids, 3) });
  ids = ['8', '9'];
  c.socket.fire('connect');
  await ticks();
  assert.deepEqual(c.s().messages.map(m => m._id), ['8', '9']);
  assert.equal(c.s().pagination.page, 1);
});

test('a reconnect refreshes the inbox and rechecks the open chat', async () => {
  const h = harness({ getChatAccess: async () => ({ data: { bookingId: 'A1', canRead: false, reason: 'NOT_PARTICIPANT' } }) });
  h.mount(HOOK).render();
  h.store.setState({ activeBookingId: 'A1' });
  await ticks();
  h.calls.length = 0;
  h.socket.fire('connect');
  await wait(350);
  assert.equal(count(h, 'getMyConversations'), 1);
  assert.equal(h.s().chatAccess.reason, 'NOT_PARTICIPANT');
});

test('a substituted barber is locked out, leaves the room and loses the open details sheet', async () => {
  let access = openAccess;
  const c = await openChat({ getChatAccess: async () => ({ data: access }), getMessages: async () => page(['1']) }, { _id: 'xA1' });
  const button = nodes(c.view.render()).find(n => n.type === 'TouchableOpacity' && text(n) === 'Booking');
  button.props.onPress();
  const sheet = () => nodes(c.view.render()).find(n => n.type === 'Modal');
  assert.equal(sheet().props.visible, true);
  assert.doesNotMatch(text(sheet()), /TRM-1/, 'a barber never sees the code');
  access = { bookingId: 'A1', canRead: false, canSend: false, reason: 'NOT_PARTICIPANT' };
  await c.s().recheckChat('A1');
  assert.equal(sheet().props.visible, false);
  const tree = c.view.render();
  assert.equal(nodes(tree).some(n => ['FlatList', 'TextInput'].includes(n.type)), false);
  assert.ok(c.socket.sent.some(e => e[0] === 'leave_booking_chat'));
});

test('a chat opened while locked loads its read-only history when the visit completes', async () => {
  let access = { bookingId: 'A1', canRead: false, canSend: false, reason: 'NOT_CONFIRMED', bookingStatus: 'IN_PROGRESS' };
  const c = await openChat({ getChatAccess: async () => ({ data: access }), getMessages: async () => page(['1', '2']) });
  c.mount(HOOK).render();
  assert.equal(count(c, 'getMessages'), 0);
  access = { ...openAccess, canSend: false, bookingStatus: 'COMPLETED' };
  c.socket.fire('booking_chat_status_updated', { bookingId: 'A1', bookingStatus: 'COMPLETED', canRead: true, canSend: false });
  await wait(350);
  await ticks();
  const tree = c.view.render();
  assert.equal(nodes(tree).find(n => n.type === 'FlatList').props.data.length, 2);
  assert.equal(nodes(tree).some(n => n.type === 'TextInput'), false);
  assert.match(text(tree), /can no longer send messages/);
});

test('a failed inbox refresh does not replace an open chat with an error', async () => {
  let offline = false;
  const c = await openChat({ getMessages: async () => page(['1']),
    getMyConversations: async () => { if (offline) throw new Error('offline'); return { data: [conv('A1', 'CONFIRMED')] }; } });
  offline = true;
  await c.s().fetchMyConversations();
  assert.ok(nodes(c.view.render()).some(n => n.type === 'FlatList'));
  const list = c.mount(LIST, { navigation: { addListener: () => () => {} } });
  c.store.setState({ conversations: [] });
  list.render();
  await ticks();
  const banner = nodes(list.render()).find(n => n.type === 'FlatList').props.ListHeaderComponent;
  const feedback = banner.type(banner.props);
  assert.match(text(feedback), /offline.*Try again/);
  const calls = count(c, 'getMyConversations');
  offline = false;
  await nodes(feedback).find(n => n.type === 'Pressable').props.onPress();
  await ticks();
  const refreshed = nodes(list.render()).find(n => n.type === 'FlatList').props;
  assert.equal(count(c, 'getMyConversations'), calls + 1);
  assert.equal(refreshed.ListHeaderComponent, null);
  assert.equal(refreshed.data.length, 1);
});

test('customer inbox search filters visible chats and never announces a booking code', async () => {
  const h = harness({ getMyConversations: async () => ({ data: [
    conv('A1', 'CONFIRMED', { unreadCount: 112 }), conv('A2', 'CONFIRMED'),
  ] }) });
  const list = h.mount(LIST, { navigation: { addListener: () => () => {} } });
  list.render();
  await ticks();
  const find = type => nodes(list.render()).find(n => n.type === type || n.type?.name === type).props;
  const search = find('SearchField').onChangeText;
  search('Person A1');
  const rows = find('FlatList');
  assert.equal(rows.data.length, 1);
  const row = rows.renderItem({ item: rows.data[0] });
  assert.match(text(row), /99\+/);
  assert.match(row.props.accessibilityLabel, /112 unread/);
  assert.doesNotMatch(row.props.accessibilityLabel, /CODE-/);
  search('CODE-A1');
  assert.equal(find('FlatList').data.length, 0);
  search('');
  assert.equal(find('FlatList').data.length, 2);
});

test('a failed refresh keeps the conversation visible with a retry', async () => {
  let offline = false;
  const h = harness({ getMyConversations: async () => {
    if (offline) throw new Error('offline');
    return { data: [conv('A1', 'CONFIRMED')] };
  } });
  const list = h.mount(LIST, { navigation: { addListener: () => () => {} } });
  const rows = () => nodes(list.render()).find(n => n.type === 'FlatList').props;
  rows();
  await ticks();
  offline = true;
  await rows().onRefresh();
  assert.equal(rows().data.length, 1);
  assert.equal(rows().ListHeaderComponent.props.state, 'stale');
});
