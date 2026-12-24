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
      if (method === 'post' && args[0] === '/api/bookings/quote' && !args[1]?.redeemPoints) return server.plain ? server.plain(args[1]) : plainQuote(1000);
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

// ---------- P4-31 loyalty redemption ----------
// A held quote starts an expiry timer; it must not keep the test process open.
const realTimeout = global.setTimeout;
global.setTimeout = (fn, ms, ...rest) => { const timer = realTimeout(fn, ms, ...rest); timer.unref?.(); return timer; };
const Q = 'f'.repeat(24);
const util = app().load('utils/redemption');
const later = (ms = 5 * 60000) => new Date(Date.now() + ms).toISOString();
const quoteOf = (points = 200, over = {}) => ({ subtotal: 1000, discountAmount: points / 2, pointsToRedeem: points,
  totalAmount: 1000 - points / 2, depositAmount: (1000 - points / 2) * 0.3, currency: 'PKR', quoteId: Q, expiresAt: later(), ...over });

test('a quote is read only when it matches the points asked for', () => {
  const q = util.readQuote(quoteOf(200), 200);
  assert.deepEqual([q.subtotal, q.discountAmount, q.totalAmount, q.depositAmount, q.remaining], [1000, 100, 900, 270, 630]);
  for (const [data, points] of [[quoteOf(200), 300], [quoteOf(200, { quoteId: null }), 200], [quoteOf(200, { totalAmount: 1200 }), 200],
    [quoteOf(200, { expiresAt: 'soon' }), 200], [quoteOf(200, { depositAmount: -1 }), 200], [null, 200]]) {
    assert.equal(util.readQuote(data, points), null);
  }
});

test('points move in blocks of 100 and never above what the server says is spendable', () => {
  assert.equal(util.stepPoints(0, 1, 250), 100);
  assert.equal(util.stepPoints(200, 1, 250), 200);
  assert.equal(util.stepPoints(0, -1, 800), 0);
  assert.equal(util.stepPoints(0, 1, null), 0);
  assert.equal(util.quoteLive({ expiresAt: Date.now() + 10000 }), false);
  assert.equal(util.quoteLive({ expiresAt: Date.now() + 60000 }), true);
});

test('a quote key changes with any part of the selection', () => {
  const base = { account: 'me', barberProfileId: 'p', serviceIds: ['a', 'b'], date, startTime: '10:00', points: 200 };
  assert.equal(util.selectionKey(base), util.selectionKey({ ...base, serviceIds: ['b', 'a'] }));
  for (const change of [{ account: 'x' }, { barberProfileId: 'q' }, { serviceIds: ['a'] }, { date: '2099-02-01' },
    { startTime: '10:30' }, { points: 300 }]) assert.notEqual(util.selectionKey(base), util.selectionKey({ ...base, ...change }));
});

test('the quote request sends the selection and points; the summary passes spendable points', async () => {
  const a = app({ post: () => ok(quoteOf()), get: () => ok({ balance: 800, completedCount: 5, visitsUntilBonus: 5, redeemablePoints: 800 }) });
  await a.load('services/bookingService').default.getBookingQuote({ barberProfileId: 'p', serviceIds: ['s'], date,
    startTime: '10:00', redeemPoints: 200 }, 'token');
  assert.deepEqual(a.calls[0].slice(1, 3), ['/api/bookings/quote', { barberProfileId: 'p', serviceIds: ['s'], date, startTime: '10:00', redeemPoints: 200 }]);
  const { getLoyaltySummary } = a.load('services/loyaltyService');
  assert.equal((await getLoyaltySummary('token')).redeemablePoints, 800);
  const b = app({ get: () => ok({ balance: 50, completedCount: 1, visitsUntilBonus: 4, redeemablePoints: 900 }) });
  assert.equal((await b.load('services/loyaltyService').getLoyaltySummary('token')).redeemablePoints, null);
});

// The review screen, with the redemption flag on or off.
const PARTS = ['RedeemPoints', 'Row', 'DepositSheet'];
const show = node => Array.isArray(node) ? node.map(show) : !node || typeof node !== 'object' ? node
  : typeof node.type === 'function' && PARTS.includes(node.type.name) ? show(node.type(node.props))
    : { ...node, props: { ...node.props, children: show(node.props?.children) } };
const all = node => typeof node === 'string' || typeof node === 'number' ? String(node) : Array.isArray(node)
  ? node.map(all).join('') : node && typeof node === 'object' ? all(node.props?.children) : '';
const pricedSlot = { ...slot, startTime: '10:00', endTime: '10:30' };
// What the server's create response adds for a booking made with a quote (both flows).
const priced = body => body.quoteId ? (({ subtotal, discountAmount, pointsToRedeem, totalAmount, depositAmount }) =>
  ({ subtotal, discountAmount, pointsToRedeem, totalAmount, depositAmount, quoteId: body.quoteId }))(quoteOf(body.redeemPoints)) : {};
const created = (body, over = {}) => ok({ ...confirmed, ...priced(body), ...over });
const refuse = (code, message = code, status = 409) => { throw { response: { status, data: { success: false, message, error: { code, message } } } }; };
function reviewScreen({ flag = true, row = pricedSlot, flow = 'TIMER', quote = body => ok(quoteOf(body.redeemPoints)),
  create = body => created(body, flow === 'OFF_PEAK' ? { status: 'PENDING_BARBER_APPROVAL' } : {}), redeemable = 800, loyalty, plain } = {}) {
  const a = app({
    get: url => url.endsWith('/loyalty') ? loyalty ? loyalty() : ok({ balance: redeemable, completedCount: 5, visitsUntilBonus: 5, redeemablePoints: redeemable })
      : ok(times(row, flow)),
    post: (url, body) => url.endsWith('/quote') ? quote(body) : create(body),
    plain,
  }, { 'utils/featureFlags': { supports: name => flag && name === 'redemption' } });
  const view = a.mount(a.load(explore + 'BookingReviewScreen').default, { navigation: a.navigation,
    route: { params: { ...params, selectedServices: [{ _id: 's', price: 1000, durationMinutes: 30 }],
      selectedSlot: { ...row, bookingFlow: flow } } } });
  const render = async () => show(await settle(view));
  const press = (tree, match) => pressables(tree).find(n => n.props.accessibilityLabel === match || words(n) === match);
  // Off-peak sends the request from the deposit sheet's pay button, every other flow from the main button.
  const submit = tree => pressables(tree).find(n => n.props.onPress?.name === 'handleConfirmBooking') ||
    pressables(tree).find(n => n.props.accessibilityLabel === 'sheet-pay');
  const posts = url => a.calls.filter(c => c[0] === 'post' && c[1] === url).map(c => c[2]);
  // Choose n blocks of points and check the discount.
  const redeem = async (blocks = 1) => {
    let tree = await render();
    for (let i = 0; i < blocks; i++) { press(tree, 'More points').props.onPress(); tree = await render(); }
    press(tree, 'Check discount').props.onPress();
    return render();
  };
  return { a, view, render, press, submit, posts, redeem };
}

test('with the flag off nothing about points is shown or sent', async () => {
  const r = reviewScreen({ flag: false });
  const tree = await r.render();
  assert.doesNotMatch(all(tree), /Use points/);
  r.submit(tree).props.onPress();
  await r.render();
  assert.deepEqual(r.posts('/api/bookings'), [{ barberProfileId: 'p', serviceIds: ['s'], date, startTime: '10:00', expectedTotalAmount: 1000 }]);
  assert.equal(r.a.calls.some(c => String(c[1]).endsWith('/loyalty')), false);
});

test('a checked discount shows the server amounts and is sent with the booking', async () => {
  const r = reviewScreen();
  let tree = await r.render();
  assert.match(all(tree), /800 points available/);
  r.press(tree, 'More points').props.onPress(); tree = await r.render();
  r.press(tree, 'More points').props.onPress(); tree = await r.render();
  r.press(tree, 'Check discount').props.onPress(); tree = await r.render();
  const text = all(tree);
  assert.match(text, /Points discount \(200\)- Rs\. 100/);
  assert.match(text, /TotalRs\. 900/);
  assert.match(text, /Deposit after the barber acceptsRs\. 270/);
  assert.match(text, /Pay at the salonRs\. 630/);
  assert.match(text, /TOTAL AFTER POINTSRs\. 900/);
  r.submit(tree).props.onPress(); r.submit(tree).props.onPress();
  await r.render();
  assert.deepEqual(r.posts('/api/bookings'), [{ barberProfileId: 'p', serviceIds: ['s'], date, startTime: '10:00', expectedTotalAmount: 900, quoteId: Q, redeemPoints: 200 }]);
});

test('points without a checked discount are never sent', async () => {
  const r = reviewScreen();
  let tree = await r.render();
  r.press(tree, 'More points').props.onPress(); tree = await r.render();
  r.submit(tree).props.onPress();
  await r.render();
  assert.equal(r.posts('/api/bookings').length, 0);
  assert.equal(r.a.alerts[0][0], 'Points discount');
});

test('removing the points returns to a normal booking', async () => {
  const r = reviewScreen();
  let tree = await r.render();
  r.press(tree, 'More points').props.onPress(); tree = await r.render();
  r.press(tree, 'Check discount').props.onPress(); tree = await r.render();
  r.press(tree, "Don't use points").props.onPress(); tree = await r.render();
  assert.doesNotMatch(all(tree), /TOTAL AFTER POINTS/);
  r.submit(tree).props.onPress();
  await r.render();
  assert.deepEqual(r.posts('/api/bookings'), [{ barberProfileId: 'p', serviceIds: ['s'], date, startTime: '10:00', expectedTotalAmount: 1000 }]);
});

test('changing the points after a check needs a new check', async () => {
  const r = reviewScreen();
  let tree = await r.render();
  r.press(tree, 'More points').props.onPress(); tree = await r.render();
  r.press(tree, 'Check discount').props.onPress(); tree = await r.render();
  r.press(tree, 'More points').props.onPress(); tree = await r.render();
  assert.doesNotMatch(all(tree), /Deposit after/);
  assert.ok(r.press(tree, 'Check discount'));
});

test('a quote about to expire is not used', async () => {
  const r = reviewScreen({ quote: () => ok(quoteOf(100, { expiresAt: later(5000) })) });
  let tree = await r.render();
  r.press(tree, 'More points').props.onPress(); tree = await r.render();
  r.press(tree, 'Check discount').props.onPress(); tree = await r.render();
  r.submit(tree).props.onPress();
  tree = await r.render();
  assert.equal(r.posts('/api/bookings').length, 0);
  assert.equal(r.a.alerts[0][0], 'Points discount');
  assert.match(all(tree), /expired/);
});

test('a refused quote keeps the customer on the review with nothing booked', async () => {
  const r = reviewScreen({ create: () => { throw { response: { status: 409,
    data: { error: { code: 'QUOTE_EXPIRED', message: 'Your quote expired. Check the discount again.' } } } }; } });
  let tree = await r.render();
  r.press(tree, 'More points').props.onPress(); tree = await r.render();
  r.press(tree, 'Check discount').props.onPress(); tree = await r.render();
  r.submit(tree).props.onPress();
  tree = await r.render();
  assert.equal(r.a.alerts[0][0], 'Points discount');
  assert.match(r.a.alerts[0][1], /Nothing was booked/);
  assert.equal(r.a.routes.length, 0);
  assert.ok(r.press(tree, 'Check discount'), 'the old quote is dropped');
  assert.equal(r.submit(tree).props.disabled, false);
});

test('a refused check shows the server limit', async () => {
  const r = reviewScreen({ quote: () => { throw { response: { status: 409,
    data: { error: { code: 'POINTS_EXCEED_DISCOUNT_CAP', message: 'At most 600 points can be used on this booking' } } } }; } });
  let tree = await r.render();
  for (let i = 0; i < 7; i++) { r.press(tree, 'More points').props.onPress(); tree = await r.render(); }
  r.press(tree, 'Check discount').props.onPress(); tree = await r.render();
  assert.match(all(tree), /At most 600 points/);
});

test('a queue request offers no points and sends none', async () => {
  const r = reviewScreen({ row: { ...held, startTime: '10:00', endTime: '10:30' },
    create: () => ok({ queued: true, position: 1, queueId: 'q1' }) });
  const tree = await r.render();
  assert.match(all(tree), /Points cannot be used on a queue request/);
  assert.ok(!r.press(tree, 'More points'));
  r.submit(tree).props.onPress();
  await r.render();
  // A queue request has no fixed price, so no expected total is sent and no price was asked for.
  assert.deepEqual(r.posts('/api/bookings'), [{ barberProfileId: 'p', serviceIds: ['s'], date, startTime: '10:00' }]);
});

test('too few points explains the minimum', async () => {
  const r = reviewScreen({ redeemable: 0 });
  assert.match(all(await r.render()), /at least 100 points/);
});

test('an account switch during the check drops the quote', async () => {
  let release;
  const r = reviewScreen({ quote: () => new Promise(resolve => { release = resolve; }) });
  let tree = await r.render();
  r.press(tree, 'More points').props.onPress(); tree = await r.render();
  r.press(tree, 'Check discount').props.onPress(); await r.render();
  r.a.session.user = { id: 'other' };
  release(ok(quoteOf(100)));
  tree = await r.render();
  assert.doesNotMatch(all(tree), /Deposit after/);
});

test('the payment screen shows the points discount from the booking, not a new calculation', () => {
  const source = fs.readFileSync(path.join(SRC, 'screens/Customer/Bookings/PaymentScreen.js'), 'utf8');
  assert.match(source, /Number\(booking\?\.discountAmount\) > 0/);
  assert.match(source, /const totalAmount = Number\(booking\?\.totalAmount \|\| 0\)/);
});

// ---------- Review findings ----------
const modalText = tree => all(nodes(tree).find(n => n.type === 'Modal' && n.props.visible) || '');

// 1. Booking confirmation
for (const flow of ['TIMER', 'OFF_PEAK']) {
  test(flow + ': a booking with points succeeds only when the response repeats the quote', async () => {
    const r = reviewScreen({ flow });
    r.submit(await r.redeem(2)).props.onPress();
    const tree = await r.render();
    assert.match(modalText(tree), /BOOKING SUBMITTED/);
    assert.match(modalText(tree), flow === 'OFF_PEAK' ? /200 points were used/ : /200 points will be used when you pay the deposit/);
    assert.equal(r.a.alerts.length, 0);
    assert.match(all(tree), /TOTAL AFTER POINTSRs\. 900/);
  });
  for (const [name, over] of Object.entries({
    'another quote': { quoteId: 'e'.repeat(24) }, 'no quote id': { quoteId: null }, 'other points': { pointsToRedeem: 100 },
    'other subtotal': { subtotal: 1100 }, 'no discount': { discountAmount: 0 }, 'full total': { totalAmount: 1000 },
    'other deposit': { depositAmount: 300 }, 'missing deposit': { depositAmount: undefined }, 'text total': { totalAmount: '900' },
  })) {
    test(flow + ': a response with ' + name + ' is treated as unconfirmed and locks the screen', async () => {
      const r = reviewScreen({ flow, create: body => created(body, { ...(flow === 'OFF_PEAK' && { status: 'PENDING_BARBER_APPROVAL' }), ...over }) });
      r.submit(await r.redeem(2)).props.onPress();
      const tree = await r.render();
      assert.equal(modalText(tree), '');
      assert.equal(r.a.alerts.at(-1)[0], 'Check your bookings');
      assert.equal(r.a.alerts.at(-1)[2][0].text, 'View bookings');
      assert.equal(r.submit(tree), undefined, 'the button opens My Bookings instead');
      assert.ok(r.press(tree, 'My bookings'));
      assert.equal(r.posts('/api/bookings').length, 1);
      assert.equal(r.a.load('utils/submissionLock').hasUnconfirmed('me'), true);
    });
  }
}

test('a queued reply to a booking with points is not accepted as a queue place', async () => {
  const r = reviewScreen({ create: () => ok({ queued: true, position: 1, queueId: 'q1' }) });
  r.submit(await r.redeem(1)).props.onPress();
  await r.render();
  assert.equal(r.a.alerts.at(-1)[0], 'Check your bookings');
});

test('amounts in the response are compared in paisa', () => {
  const q = util.readQuote(quoteOf(100, { subtotal: 883, discountAmount: 50, totalAmount: 833, depositAmount: 249.9 }), 100);
  const same = { quoteId: Q, pointsToRedeem: 100, subtotal: 883, discountAmount: 50, totalAmount: 833 };
  assert.equal(util.confirmsQuote({ ...same, depositAmount: 249.89999999999998 }, q), true);
  assert.equal(util.confirmsQuote({ ...same, depositAmount: 249.91 }, q), false);
});

for (const flow of ['TIMER', 'OFF_PEAK']) test(flow + ': a booking without points still needs no price fields', async () => {
  const r = reviewScreen({ flow });
  r.submit(await r.render()).props.onPress();
  const tree = await r.render();
  assert.match(modalText(tree), /BOOKING SUBMITTED/);
  assert.doesNotMatch(modalText(tree), /points/i);
});

// 2. Insufficient points
for (const during of ['quoting', 'booking']) for (const next of ['zero', 'failed', 'unknown']) {
  test('INSUFFICIENT_POINTS while ' + during + ' with a ' + next + ' new balance can be cleared by the customer', async () => {
    let reads = 0;
    const balance = value => ok({ balance: value ?? 800, completedCount: 5, visitsUntilBonus: 5, redeemablePoints: value });
    const r = reviewScreen({
      loyalty: () => { if (reads++ === 0) return balance(800); if (next === 'failed') throw new Error('offline'); return balance(next === 'zero' ? 0 : undefined); },
      quote: body => during === 'quoting' ? refuse('INSUFFICIENT_POINTS', 'You do not have enough points') : ok(quoteOf(body.redeemPoints)),
      create: body => body.quoteId ? refuse('INSUFFICIENT_POINTS', 'You do not have enough points') : created(body),
    });
    let tree = await r.redeem(2);
    if (during === 'booking') { r.submit(tree).props.onPress(); tree = await r.render(); }
    assert.equal(reads, 2, 'the balance is read again');
    assert.match(all(tree), /do not have enough points/);
    const before = r.posts('/api/bookings').length;
    r.submit(tree).props.onPress(); tree = await r.render();
    assert.equal(r.posts('/api/bookings').length, before, 'no full-price booking is sent behind the selection');
    assert.equal(r.a.alerts.at(-1)[0], 'Points discount');
    r.press(tree, "Don't use points").props.onPress(); tree = await r.render();
    r.submit(tree).props.onPress(); tree = await r.render();
    assert.deepEqual(r.posts('/api/bookings').at(-1), { barberProfileId: 'p', serviceIds: ['s'], date, startTime: '10:00', expectedTotalAmount: 1000 });
    assert.match(modalText(tree), /BOOKING SUBMITTED/);
  });
}

test('a failed balance can be retried', async () => {
  let reads = 0;
  const r = reviewScreen({ loyalty: () => { if (reads++ === 0) throw new Error('offline');
    return ok({ balance: 300, completedCount: 5, visitsUntilBonus: 5, redeemablePoints: 300 }); } });
  let tree = await r.render();
  assert.match(all(tree), /points could not be loaded/);
  r.press(tree, 'Try again').props.onPress(); tree = await r.render();
  assert.match(all(tree), /300 points available/);
  assert.ok(r.press(tree, 'More points'));
});

test('a balance the server did not describe is an error with a retry, not an endless spinner', async () => {
  const r = reviewScreen({ loyalty: () => ok({ balance: 300, completedCount: 5, visitsUntilBonus: 5 }) });
  assert.ok(r.press(await r.render(), 'Try again'));
});

test('points the server will not let anyone spend are not described as too few', async () => {
  const r = reviewScreen({ loyalty: () => ok({ balance: 800, completedCount: 5, visitsUntilBonus: 5, redeemablePoints: 0 }) });
  const text = all(await r.render());
  assert.match(text, /cannot be used right now/);
  assert.doesNotMatch(text, /at least 100/);
});

// 3. Quote invalidation
test('removing 100 points and choosing 100 again needs a new quote', async () => {
  const r = reviewScreen();
  let tree = await r.redeem(1);
  r.press(tree, "Don't use points").props.onPress(); tree = await r.render();
  r.press(tree, 'More points').props.onPress(); tree = await r.render();
  assert.ok(r.press(tree, 'Check discount'));
  assert.doesNotMatch(all(tree), /TOTAL AFTER POINTS/);
  r.submit(tree).props.onPress(); await r.render();
  assert.equal(r.posts('/api/bookings').length, 0);
});

test('stepping away and back before the next render also drops the quote', async () => {
  const r = reviewScreen();
  const tree = await r.redeem(1);
  r.press(tree, 'More points').props.onPress();
  r.press(tree, 'Fewer points').props.onPress();
  assert.ok(r.press(await r.render(), 'Check discount'));
});

// The hook alone, so each part of the selection can change underneath it.
function hook(quote = body => ok(quoteOf(body.redeemPoints))) {
  const a = app({ get: () => ok({ balance: 800, completedCount: 5, visitsUntilBonus: 5, redeemablePoints: 800 }),
    post: (url, body) => quote(body) });
  const props = { enabled: true, barberProfileId: 'p', serviceIds: ['s', 't'], date, startTime: '10:00' };
  const view = a.mount(a.load('hooks/useRedemption').default, props);
  return { a, props, render: () => settle(view), view };
}
const CHANGES = { barberProfileId: 'q', serviceIds: ['s'], date: '2099-01-06', startTime: '11:00', enabled: false };
for (const [field, value] of Object.entries(CHANGES)) {
  test('changing ' + field + ' and back drops the quote and ignores a pending check', async () => {
    const h = hook();
    (await h.render()).change(1); (await h.render()).check();
    assert.ok((await h.render()).quote);
    const old = h.props[field];
    h.props[field] = value; assert.equal((await h.render()).quote, null);
    h.props[field] = old; assert.equal((await h.render()).quote, null);

    let release;
    const p = hook(() => new Promise(resolve => { release = resolve; }));
    (await p.render()).change(1); (await p.render()).check();
    assert.equal((await p.render()).checking, true);
    p.props[field] = value; await p.render();
    p.props[field] = old; await p.render();
    release(ok(quoteOf(100)));
    const r = await p.render();
    assert.equal(r.quote, null); assert.equal(r.checking, false); assert.equal(r.error, '');
  });
}

test('an account switch clears points, quote and balance, also after switching back', async () => {
  const h = hook();
  (await h.render()).change(1); (await h.render()).check();
  assert.ok((await h.render()).quote);
  h.a.session.user = { id: 'other' };
  const first = h.view.render();
  assert.deepEqual([first.points, first.quote, first.redeemable, first.balance], [0, null, null, null]);
  await h.render();
  h.a.session.user = { id: 'me' };
  const back = await h.render();
  assert.deepEqual([back.points, back.quote], [0, null]);
});

test('a balance that arrives after an account switch is ignored', async () => {
  const waiting = [];
  const a = app({ get: () => new Promise(resolve => waiting.push(resolve)) });
  const view = a.mount(a.load('hooks/useRedemption').default, { enabled: true, barberProfileId: 'p', serviceIds: ['s'], date, startTime: '10:00' });
  await settle(view);
  a.session.user = { id: 'other' }; await settle(view);
  waiting[0](ok({ balance: 800, completedCount: 5, visitsUntilBonus: 5, redeemablePoints: 800 }));
  assert.equal((await settle(view)).redeemable, null);
});

test('two quick taps on Check discount send one quote request', async () => {
  const r = reviewScreen();
  let tree = await r.render();
  r.press(tree, 'More points').props.onPress(); tree = await r.render();
  const check = r.press(tree, 'Check discount').props.onPress;
  check(); check(); await r.render();
  assert.equal(r.posts('/api/bookings/quote').length, 1);
});

test('a held quote leaves the screen when it reaches the expiry margin', async () => {
  const r = reviewScreen({ quote: body => ok(quoteOf(body.redeemPoints, { expiresAt: later(15150) })) });
  assert.match(all(await r.redeem(1)), /TOTAL AFTER POINTS/);
  await new Promise(resolve => realTimeout(resolve, 250));
  const tree = await r.render();
  assert.doesNotMatch(all(tree), /TOTAL AFTER POINTS/);
  assert.match(all(tree), /expired/);
  assert.ok(r.press(tree, 'Check discount'));
});

test('a quote that expired while timers were paused is still refused', async () => {
  const r = reviewScreen();
  let tree = await r.redeem(1);
  const now = Date.now;
  try {
    Date.now = () => now() + 4 * 60000 + 50000; // 10 seconds left
    r.submit(tree).props.onPress(); tree = await r.render();
  } finally { Date.now = now; }
  assert.equal(r.posts('/api/bookings').length, 0);
  assert.match(r.a.alerts[0][1], /expired/);
  assert.ok(r.press(tree, 'Check discount'));
});

test('two quick taps on Confirm send one booking with points', async () => {
  const r = reviewScreen({ flow: 'OFF_PEAK' });
  const submit = r.submit(await r.redeem(1)).props.onPress;
  submit(); submit(); await r.render();
  assert.equal(r.posts('/api/bookings').length, 1);
});

test('an account switch after booking hides the earlier price', async () => {
  const r = reviewScreen();
  r.submit(await r.redeem(1)).props.onPress(); await r.render();
  r.a.session.user = { id: 'other' };
  assert.doesNotMatch(all(await r.render()), /TOTAL AFTER POINTS/);
});

test('connection and server failures of a check are told apart', () => {
  assert.match(util.quoteMessage({ isAxiosError: true, message: 'Network Error' }), /No connection/);
  assert.match(util.quoteMessage(new Error('odd reply')), /could not be checked/);
});

// 4. Quote validation
test('quotes with a wrong currency or inconsistent money are rejected', () => {
  for (const over of [{ currency: 'USD' }, { currency: undefined }, { quoteId: 'short' }, { pointsToRedeem: 100 }, { expiresAt: later(-1000) },
    { discountAmount: -100, totalAmount: 1100 }, { discountAmount: 1100, totalAmount: -100 }, { discountAmount: 1100, totalAmount: 0, depositAmount: 0 },
    { totalAmount: 950 }, { totalAmount: 900.01 }, { depositAmount: 900.01 }, { depositAmount: NaN }, { subtotal: '1000' }]) {
    assert.equal(util.readQuote(quoteOf(200, over), 200), null, JSON.stringify(over));
  }
  const cents = quoteOf(100, { subtotal: 100.3, discountAmount: 50.1, totalAmount: 50.199999999999996, depositAmount: 15.06 });
  const q = util.readQuote(cents, 100);
  assert.ok(q); assert.equal(q.remaining, 35.14);
});

test('an invalid quote reply is explained and never used', async () => {
  const r = reviewScreen({ quote: body => ok(quoteOf(body.redeemPoints, { totalAmount: 1 })) });
  const tree = await r.redeem(1);
  assert.match(all(tree), /could not be confirmed/);
  assert.doesNotMatch(all(tree), /TOTAL AFTER POINTS/);
});

// 5. Errors
for (const points of [0, 1]) test('START_TIME_PASSED when booking ' + (points ? 'with' : 'without') + ' points goes back to the times', async () => {
  const r = reviewScreen({ create: () => refuse('START_TIME_PASSED', 'This time has already passed.', 400) });
  r.submit(points ? await r.redeem(1) : await r.render()).props.onPress();
  await r.render();
  assert.equal(r.a.alerts.at(-1)[0], 'Time has passed');
  assert.equal(r.a.alerts.at(-1)[2][0].text, 'Refresh available times');
});

test('START_TIME_PASSED while checking a discount goes back to the times', async () => {
  const r = reviewScreen({ quote: () => refuse('START_TIME_PASSED', 'This time has already passed', 400) });
  await r.redeem(1);
  assert.equal(r.a.alerts.at(-1)[0], 'Time has passed');
  assert.equal(r.a.alerts.at(-1)[2][0].text, 'Refresh available times');
});

test('a redemption refusal is not shown as one when no points were sent', async () => {
  const r = reviewScreen({ create: () => refuse('QUOTE_EXPIRED') });
  r.submit(await r.render()).props.onPress();
  await r.render();
  assert.notEqual(r.a.alerts.at(-1)[0], 'Points discount');
});

test('a slot that became a queue keeps the customer here, and only an explicit removal books without points', async () => {
  const r = reviewScreen({ create: body => body.quoteId ? refuse('REDEMPTION_NOT_AVAILABLE_IN_QUEUE', 'Points cannot be used when joining a queue.') : created(body) });
  r.submit(await r.redeem(1)).props.onPress();
  const tree = await r.render();
  assert.equal(r.a.alerts.at(-1)[0], 'Points discount');
  assert.equal(r.posts('/api/bookings').length, 1);
  assert.ok(r.press(tree, "Don't use points"));
});

test('a taken slot is still a time problem when points were sent', async () => {
  const r = reviewScreen({ create: () => refuse('SLOT_NOT_AVAILABLE') });
  r.submit(await r.redeem(1)).props.onPress(); await r.render();
  assert.equal(r.a.alerts.at(-1)[0], 'Time just taken');
});

// 6. Prices
for (const flow of ['TIMER', 'OFF_PEAK']) test(flow + ': breakdown, panel and footer agree and say when the deposit is due', async () => {
  const r = reviewScreen({ flow });
  const text = all(await r.redeem(2));
  assert.match(text, /Price breakdownServicesRs\. 1,000Points discount- Rs\. 100.*?TotalRs\. 900/);
  assert.match(text, /TOTAL AFTER POINTSRs\. 900/);
  assert.doesNotMatch(text, /Deposit now/);
  assert.match(text, flow === 'OFF_PEAK' ? /Deposit recorded when you submitRs\. 270/ : /Deposit after the barber acceptsRs\. 270/);
  assert.match(text, flow === 'OFF_PEAK' ? /Points are taken when you submit/ : /Points are taken when you pay the deposit/);
});

test('a price that changed on the server is shown everywhere and pointed out', async () => {
  const r = reviewScreen({ quote: () => ok(quoteOf(100, { subtotal: 1200, totalAmount: 1150, depositAmount: 345 })) });
  const text = all(await r.redeem(1));
  assert.match(text, /Price breakdownServicesRs\. 1,200/);
  assert.match(text, /TOTAL AFTER POINTSRs\. 1,150/);
  assert.match(text, /prices changed/);
});

test('redemption stays off without the feature flag', () => {
  const before = process.env.EXPO_PUBLIC_M5_FEATURES;
  try {
    delete process.env.EXPO_PUBLIC_M5_FEATURES;
    assert.equal(app().load('utils/featureFlags').supports('redemption'), false);
  } finally { if (before !== undefined) process.env.EXPO_PUBLIC_M5_FEATURES = before; }
});

// ---------- P4-39 server prices with salon discounts ----------
const priceOf = (over = {}) => ({ originalSubtotal: 2000, serviceDiscountAmount: 400, subtotal: 1600, discountAmount: 0,
  pointsToRedeem: 0, totalAmount: 1600, depositAmount: 480, remainingAmount: 1120, currency: 'PKR', quoteId: null, ...over });
const plainOf = (over, calls) => body => { calls?.push(body); return ok(priceOf(over)); };

test('the price is asked for even with points off, and a salon discount is shown with the server totals', async () => {
  const asked = [];
  const r = reviewScreen({ flag: false, plain: plainOf({}, asked) });
  const tree = await r.render();
  assert.equal(asked.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(asked[0])), { barberProfileId: 'p', serviceIds: ['s'], date, startTime: '10:00' });
  const text = all(tree);
  assert.match(text, /Salon discount- Rs\. 400/);
  assert.match(text, /Services.*Rs\. 2,000/);
  assert.match(text, /Total.*Rs\. 1,600/);
  assert.match(text, /Deposit \(30%\)Rs\. 480/);
  assert.match(text, /Pay at the salonRs\. 1,120/);
  r.submit(tree).props.onPress();
  await r.render();
  assert.equal(r.posts('/api/bookings')[0].expectedTotalAmount, 1600);
});

test('a salon discount plus points shows every line and sends the points total', async () => {
  const quote = body => ok(priceOf({ discountAmount: body.redeemPoints / 2, pointsToRedeem: body.redeemPoints,
    totalAmount: 1600 - body.redeemPoints / 2, depositAmount: (1600 - body.redeemPoints / 2) * 0.3,
    remainingAmount: (1600 - body.redeemPoints / 2) * 0.7, quoteId: Q, expiresAt: later() }));
  const r = reviewScreen({ plain: plainOf(), quote });
  let tree = await r.render();
  r.press(tree, 'More points').props.onPress(); tree = await r.render();
  r.press(tree, 'More points').props.onPress(); tree = await r.render();
  r.press(tree, 'Check discount').props.onPress(); tree = await r.render();
  const text = all(tree);
  assert.match(text, /Salon discount- Rs\. 400/);
  assert.match(text, /Points discount- Rs\. 100/);
  assert.match(text, /Rs\. 1,500/);
  assert.match(text, /Rs\. 450/);
  assert.match(text, /Rs\. 1,050/);
  r.submit(tree).props.onPress();
  await r.render();
  assert.equal(r.posts('/api/bookings')[0].expectedTotalAmount, 1500);
});

test('a zero total and zero discounts are kept, not hidden or replaced', async () => {
  const r = reviewScreen({ flag: false, plain: plainOf({ originalSubtotal: 1000, serviceDiscountAmount: 1000, subtotal: 0,
    totalAmount: 0, depositAmount: 0, remainingAmount: 0 }) });
  const tree = await r.render();
  assert.match(all(tree), /Total.*Rs\. 0/);
  r.submit(tree).props.onPress();
  await r.render();
  assert.equal(r.posts('/api/bookings')[0].expectedTotalAmount, 0);
});

test('a price that does not add up is not used and nothing can be booked on it', async () => {
  const r = reviewScreen({ flag: false, plain: plainOf({ totalAmount: 1000 }) });
  const tree = await r.render();
  assert.equal(r.submit(tree).props.disabled, true);
  assert.match(all(tree), /Tap to try again/);
  assert.equal(r.posts('/api/bookings').length, 0);
});

test('PRICE_CHANGED books nothing, shows the new price and needs a new confirmation', async () => {
  let total = 1600;
  const r = reviewScreen({ flag: false,
    plain: () => ok(priceOf({ serviceDiscountAmount: 2000 - total, subtotal: total, totalAmount: total,
      depositAmount: total * 0.3, remainingAmount: total * 0.7 })),
    create: () => { total = 2000; refuse('PRICE_CHANGED', 'The price changed. Check the price again.');
    } });
  let tree = await r.render();
  r.submit(tree).props.onPress();
  tree = await r.render();
  tree = await r.render();
  assert.equal(r.posts('/api/bookings').length, 1, 'never resent on its own');
  assert.equal(r.a.alerts[0][0], 'The price changed');
  assert.match(r.a.alerts[0][1], /Nothing was booked/);
  assert.match(all(tree), /Confirm new price/);
  assert.match(all(tree), /Total.*Rs\. 2,000/);
  assert.equal(r.submit(tree).props.disabled, false);
});

test('a queue request asks for no price and sends no expected total', async () => {
  const asked = [];
  const r = reviewScreen({ flag: false, row: { ...held, startTime: '10:00', endTime: '10:30' }, plain: plainOf({}, asked),
    create: () => ok({ queued: true, position: 1, queueId: 'q1' }) });
  const tree = await r.render();
  assert.equal(asked.length, 0);
  r.submit(tree).props.onPress();
  await r.render();
  assert.equal('expectedTotalAmount' in r.posts('/api/bookings')[0], false);
});

test('pricing helpers keep zeroes and refuse mismatched amounts', () => {
  const { readPrice, priceRows, bookingPrice } = util && app().load('utils/pricing');
  assert.equal(readPrice(priceOf({ totalAmount: 1 })), null);
  assert.equal(readPrice(priceOf({ depositAmount: 5000, remainingAmount: -3400 })), null);
  assert.equal(readPrice(priceOf({ currency: 'USD' })), null);
  assert.equal(readPrice(priceOf({ pointsToRedeem: 100 })), null);
  assert.equal(readPrice(null), null);
  assert.equal(readPrice(priceOf()).quoteId, null);
  assert.deepEqual(priceRows(readPrice(priceOf())).map(row => row.key), ['services', 'service', 'total', 'deposit', 'remaining']);
  assert.deepEqual(priceRows(readPrice(priceOf({ serviceDiscountAmount: 0, subtotal: 2000, totalAmount: 2000,
    depositAmount: 600, remainingAmount: 1400 }))).map(row => row.key), ['services', 'total', 'deposit', 'remaining']);
  assert.equal(bookingPrice({ totalAmount: 0 }).totalAmount, 0);
  assert.equal(bookingPrice({ totalAmount: 'x' }), null);
  assert.equal(bookingPrice({ totalAmount: 1500, discountAmount: 100, subtotal: 1600, originalSubtotal: 2000 }).serviceDiscountAmount, 400);
});
