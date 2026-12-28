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
const PURE = ['DepositSheet', 'Panel', 'State', 'Button', 'Field'];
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

const panelNative = {
  ...native, Modal: 'Modal', TextInput: 'TextInput', KeyboardAvoidingView: 'KeyboardAvoidingView',
  Platform: { OS: 'android' },
};

const testMocks = {
  'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
  '@expo/vector-icons': { Ionicons: 'Icon' },
  '@react-navigation/native': { useIsFocused: () => true },
  'services/barberSocket': { getBarberSocket: () => null },
  'hooks/useLiveRefresh': () => {},
  'navigation/navigationRef': { navigate() {} },
};

const explore = 'screens/Customer/Explore/';
const date = '2099-01-05';
const slot = { startTime: '10:00', endTime: '10:30', isAvailable: true };
const held = { ...slot, isAvailable: false, unavailableReason: 'SLOT_IN_PROGRESS', canJoinQueue: true };
const wait = { queueId: 'q1', position: 2, status: 'WAITING', startTime: '10:00', bookingDate: date };
const confirmed = { customerId: 'me', branchId: 'salon', bookingId: 'visit', date, startTime: slot.startTime,
  status: 'PENDING_BARBER', appointmentCode: 'private-code' };
const ok = data => ({ data: { success: true, data } });
const times = (row = slot, bookingFlow = 'TIMER') => ({
  date, branchId: 'salon', barberId: 'p', availableSlots: [row], bookingFlow, services: [{ serviceId: 's' }],
});
const params = {
  branchId: 'salon', salon: { name: 'Salon' }, selectedServices: [{ _id: 's', price: 500, durationMinutes: 30 }],
  selectedBarber: { barberProfileId: 'p', name: 'Ali' }, selectedDate: date,
};
const plainQuote = total => ({ data: { success: true, data: { originalSubtotal: total, serviceDiscountAmount: 0, subtotal: total,
  discountAmount: 0, pointsToRedeem: 0, totalAmount: total, depositAmount: total * 0.3, remainingAmount: total - total * 0.3,
  currency: 'PKR', quoteId: null } } });
function app(server = {}, extra = {}) {
  const { mount, react } = hookRuntime();
  const session = { user: { id: 'me' }, token: 'token' };
  const auth = select => select(session);
  auth.getState = () => session;
  const calls = [], alerts = [], routes = [];
  const api = {};
  for (const method of ['get', 'post', 'delete', 'put', 'request']) {
    api[method] = async (...args) => {
      // P4-39: the review always asks the server for the plain price. Answer it without counting it as a booking call.
      if (method === 'post' && args[0] === '/api/bookings/quote' && !args[1]?.redeemPoints) return plainQuote(500);
      calls.push([method, ...args]);
      if (server[method]) return server[method](...args);
      throw new Error('Unexpected ' + method);
    };
  }
  const navigation = { isFocused: () => true, navigate: (...args) => routes.push(args), goBack() {} };
  const load = loader({ ...testMocks, react,
    'react-native': { ...panelNative, AppState: { addEventListener: () => ({ remove() {} }) },
      Alert: { alert: (...args) => alerts.push(args) } },
    // The off-peak deposit sheet has its own tests. Here it is one button: paying sends the request.
    'components/Customer/DepositSheet': { __esModule: true, default: function DepositSheet(props) {
      return react.createElement('Pressable', { accessibilityLabel: 'sheet-pay', accessibilityState: { expanded: props.visible }, onPress: props.onPay });
    } },
    'store/useAuthStore': auth, 'services/api': api, 'navigation/navigationRef': navigation, ...extra });
  const review = (row = slot, flow = 'TIMER') => {
    const view = mount(load(explore + 'BookingReviewScreen').default, { navigation,
      route: { params: { ...params, selectedSlot: { ...row, bookingFlow: flow } } } });
    const submit = pressables(view.render()).find(node => node.props.onPress?.name === 'handleConfirmBooking');
    return { ...view, submit: submit.props.onPress };
  };
  return { load, mount, session, navigation, calls, alerts, routes, review };
}

// ---------- P4-37 suggested times ----------
const { suggestionView, suggestionKey } = app().load('utils/slotSuggestions');
const free = (startTime, endTime) => ({ startTime, endTime, isAvailable: true });
const grid = [free('10:00', '10:30'), free('10:30', '11:00'), free('11:00', '11:30'),
  { ...held, startTime: '12:00', endTime: '12:30' }];
const density = (level, busyWeeks = 0) => ({ busyWeeks, weeksChecked: 6, share: busyWeeks / 6, level });
const suggested = (rows, extra = {}) => ({ barberId: 'p', date, serviceId: null, serviceIds: ['s'], strategy: 'BOOKING_DENSITY',
  history: { weeksOfData: 6, totalBookings: 40 }, suggestedSlots: rows, ...extra });
const row = (startTime, endTime, level, why = 'Usually quiet: booked on 1 of the last 6 Mondays.') =>
  ({ startTime, endTime, density: level ? density(level, 1) : null, whySuggested: why });

test('density levels keep the server order and wording', () => {
  const view = suggestionView(suggested([row('11:00', '11:30', 'LOW'), row('10:00', '10:30', 'MEDIUM'),
    row('10:30', '11:00', 'HIGH')]), grid, { barberId: 'p', date, serviceIds: ['s'] });
  assert.equal(view.title, 'Quieter times');
  assert.match(view.subtitle, /last 6 weeks/);
  assert.deepEqual(view.items.map(i => [i.startTime, i.level]), [['11:00', 'Quiet'], ['10:00', 'Moderate'], ['10:30', 'Busy']]);
  assert.equal(view.items[0].why, 'Usually quiet: booked on 1 of the last 6 Mondays.');
  assert.equal(view.items[0].slot, grid[2]);
});

test('without enough history there is no density badge', () => {
  const view = suggestionView(suggested([row('10:00', '10:30', null, 'Available slot.')], { strategy: 'NOT_ENOUGH_HISTORY' }),
    grid, { barberId: 'p', date, serviceIds: ['s'] });
  assert.equal(view.title, 'Suggested times');
  assert.deepEqual([view.items[0].level, view.items[0].tone, view.items[0].why], [null, null, '']);
});

test('only slots the grid still lists as free are suggested', () => {
  const view = suggestionView(suggested([row('12:00', '12:30', 'LOW'), row('09:00', '09:30', 'LOW'),
    row('10:00', '10:45', 'LOW'), row('10:30', '11:00', 'LOW'), row('10:30', '11:00', 'LOW'),
    row('11:00', '11:30', 'SILENT')]), grid, { barberId: 'p', date, serviceIds: ['s'] });
  assert.deepEqual(view.items.map(i => i.startTime), ['10:30']);
});

test('a reply for another barber, date or unknown strategy shows nothing', () => {
  const rows = [row('10:00', '10:30', 'LOW')];
  for (const wrong of [{ barberId: 'x' }, { date: '2099-02-01' }, { strategy: 'AI' }, { suggestedSlots: null }]) {
    assert.equal(suggestionView(suggested(rows, wrong), grid, { barberId: 'p', date, serviceIds: ['s'] }), null, JSON.stringify(wrong));
  }
  assert.equal(suggestionView(suggested([]), grid, { barberId: 'p', date, serviceIds: ['s'] }), null);
  assert.equal(suggestionView(null, grid, { barberId: 'p', date, serviceIds: ['s'] }), null);
  assert.equal(suggestionKey('p', date, ['b', 'a']), suggestionKey('p', date, ['a', 'b']));
});

test('services must match the request exactly, in any order', () => {
  const rows = [row('10:00', '10:30', 'LOW')];
  const view = (returned, requested) => suggestionView(suggested(rows, { serviceIds: returned }), grid,
    { barberId: 'p', date, serviceIds: requested });
  assert.ok(view(['s1', 's2'], ['s2', 's1']), 'reversed order is the same selection');
  assert.ok(view(['s1', 's2'], ['s1', 's2']));
  // Same barber and date, different services: stale.
  for (const [returned, requested] of [[['s1'], ['s1', 's2']], [['s1', 's2'], ['s1']], [['s1', 's3'], ['s1', 's2']],
    [['s2'], ['s1']], [undefined, ['s1']], [null, ['s1']], ['s1', ['s1']], [[], ['s1']]]) {
    assert.equal(view(returned, requested), null, JSON.stringify([returned, requested]));
  }
  // Malformed or repeated IDs are never trusted, on either side.
  for (const bad of [['s1', 's1'], ['s1,s2'], [''], [' s1'], [1], [{ id: 's1' }], ['s1', null]]) {
    assert.equal(view(bad, bad), null, JSON.stringify(bad));
  }
  assert.equal(view(['s1'], undefined), null);
  assert.equal(view(['s1'], []), null);
});

test('the request sends the date, comma-separated services and a limit', async () => {
  const a = app({ get: () => ok(suggested([])) });
  await a.load('services/bookingService').default.getSuggestedSlots('p', date, ['s1', 's2'], 'token');
  const [, url, config] = a.calls[0];
  assert.equal(url, '/api/customer/barbers/p/suggested-slots');
  assert.deepEqual(config.params, { date, serviceIds: 's1,s2', limit: 5 });
  assert.equal(config.headers.Authorization, 'Bearer token');
  const bad = app({ get: () => ({ data: { success: false } }) });
  await assert.rejects(bad.load('services/bookingService').default.getSuggestedSlots('p', date, ['s'], 'token'));
});

// SuggestedTimes has no hooks, so it can be expanded in place to see its cards.
const show = node => Array.isArray(node) ? node.map(show) : node && typeof node === 'object'
  ? (typeof node.type === 'function' && node.type.name === 'SuggestedTimes' ? show(node.type(node.props))
    : { ...node, props: { ...node.props, children: show(node.props?.children) } }) : node;
const longSettle = async view => { let tree; for (let i = 0; i < 16; i++) { tree = view.render(); await tick(); } return show(tree); };
// The booking screen with a server that answers suggested-slots separately.
function screen(suggest, slots = grid) {
  const a = app({ get: (url, config) => {
    if (url.endsWith('/barbers')) return ok([{ _id: 'p', name: 'Ali', isAvailable: true }]);
    if (url.endsWith('recommended-barbers')) return ok({ groups: {} });
    if (url.endsWith('available-dates')) return ok({ barberId: 'p', bookingFlow: 'TIMER', availableDates: [date, '2099-01-06'] });
    if (url.endsWith('suggested-slots')) return suggest(config);
    return ok({ ...times(), date: config.params.date, availableSlots: slots });
  } });
  const view = a.mount(a.load(explore + 'BookingDetailsScreen').default, {
    navigation: a.navigation, route: { params: { ...params, preselectBarberId: 'p', preselectDate: date } } });
  return { a, view };
}
const card = (tree, time) => pressables(tree).find(n => n.props.accessibilityLabel?.startsWith(time + ' to'));

test('tapping a quieter time selects the same slot and Continue books it normally', async () => {
  const { a, view } = screen(() => ok(suggested([row('11:00', '11:30', 'LOW')])));
  let tree = await longSettle(view);
  assert.match(words(tree), /Quieter times/);
  card(tree, '11:00').props.onPress();
  tree = await longSettle(view);
  assert.equal(card(tree, '11:00').props.accessibilityState.selected, true);
  // The normal grid shows the same time as selected.
  for (const time of ['11:00', '10:00']) {
    const { style, accessibilityState } = button(tree, time).props;
    const [normal, pressed] = [false, true].map(pressed => style({ pressed }).flat());
    assert.equal(Boolean(normal[2]), time === '11:00');
    assert.equal(accessibilityState.selected, time === '11:00');
    assert.ok(pressed.at(-1).opacity < 1);
  }
  button(tree, 'Continue').props.onPress();
  assert.equal(a.routes[0][0], 'BookingReview');
  assert.equal(a.routes[0][1].selectedSlot.startTime, '11:00');
  assert.equal(a.routes[0][1].selectedSlot.isAvailable, true);
  assert.equal(a.calls.filter(c => c[0] === 'post').length, 0);
});

test('a failed suggestion read leaves normal booking working and can be retried', async () => {
  let fail = true;
  const { a, view } = screen(() => { if (fail) throw new Error('offline'); return ok(suggested([row('10:00', '10:30', 'LOW')])); });
  let tree = await longSettle(view);
  const retry = pressables(tree).find(n => words(n) === 'Suggested times are unavailable. Tap to retry.');
  assert.ok(retry);
  button(tree, '10:30').props.onPress();
  tree = await longSettle(view);
  assert.equal(enabled(tree, 'Continue'), true);
  fail = false;
  retry.props.onPress();
  tree = await longSettle(view);
  assert.match(words(tree), /Quieter times/);
  assert.equal(a.alerts.length, 0);
});

test('a late reply for the previous date is ignored', async () => {
  let release;
  const { view } = screen(config => config.params.date === date
    ? new Promise(resolve => { release = resolve; })
    : ok(suggested([row('10:30', '11:00', 'HIGH')], { date: '2099-01-06' })));
  let tree = await longSettle(view);
  pressables(tree).find(n => n.props.key === '2099-01-06').props.onPress();
  tree = await longSettle(view);
  release(ok(suggested([row('10:00', '10:30', 'LOW')])));
  tree = await longSettle(view);
  assert.ok(!card(tree, '10:00'));
  assert.equal(card(tree, '10:30').props.accessibilityLabel.includes('Busy'), true);
});

test('a reply for other services than the current selection is dropped', async () => {
  const { view } = screen(() => ok(suggested([row('10:00', '10:30', 'LOW')], { serviceIds: ['other'] })));
  const tree = await longSettle(view);
  assert.ok(!card(tree, '10:00'));
  assert.doesNotMatch(words(tree), /Quieter times/);
  // The normal grid still works.
  assert.ok(button(tree, '10:30'));
});

test('a held queue slot is never offered as a suggestion', async () => {
  const { view } = screen(() => ok(suggested([row('12:00', '12:30', 'LOW')])));
  const tree = await longSettle(view);
  assert.ok(!card(tree, '12:00'));
  assert.doesNotMatch(words(tree), /Quieter times/);
  assert.ok(button(tree, '12:00Queue'));
});

test('an account change drops the reply', async () => {
  let release;
  const { a, view } = screen(() => new Promise(resolve => { release = resolve; }));
  await longSettle(view);
  a.session.user = { id: 'someone-else' };
  release(ok(suggested([row('10:00', '10:30', 'LOW')])));
  const tree = await longSettle(view);
  assert.ok(!card(tree, '10:00'));
});
