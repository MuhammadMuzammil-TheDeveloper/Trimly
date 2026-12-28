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
const PURE = ['PaymentFields', 'DepositSheet', 'Panel', 'State', 'Button', 'Field'];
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
      // With the redemption flag on, the review also reads the points balance. That is not a booking call.
      if (args[0] !== '/api/customer/me/loyalty') calls.push([method, ...args]);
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
    // The button is pressed once the price has arrived, as a customer would.
    const submit = async () => {
      await settle(view);
      const tree = expand(view.render());
      const sent = (pressables(tree).find(node => node.props.onPress?.name === 'handleConfirmBooking') ||
        pressables(tree).find(node => node.props.accessibilityLabel === 'sheet-pay'))?.props.onPress();
      // The off-peak button does not return the request's promise, so let it finish.
      await sent;
      await settle(view);
      return sent;
    };
    return { ...view, submit };
  };
  return { load, mount, session, navigation, calls, alerts, routes, review };
}

const { rankBarbers, slotOptions } = app().load('services/bookingService');
const choice = data => slotOptions(data, 'p', date, 'salon', ['s'])[0];

test('recommendation groups preserve ranking, scope, leave eligibility and current breaks', () => {
  const rows = ['a', 'b', 'c', 'd', 'e'].map(_id => ({ _id, isAvailable: true }));
  rows[4].currentBreak = { endTime: '13:30' };
  const rec = (barberId, availability, salonId = 'salon') => ({ barberId, availability, salon: { salonId } });
  const list = rankBarbers(rows, {
    available: [rec('b'), rec('a'), rec('e')],
    onBreak: [rec('d', { backAt: '12:45', reason: 'Lunch' })],
    onLeave: [rec('c', { isBookable: true }), rec('f', { isBookable: false }), rec('x', {}, 'another')],
  }, 'salon');
  assert.deepEqual(list.map(b => b._id), ['b', 'a', 'e', 'd', 'c', 'f']);
  assert.deepEqual(list.map(b => b.isAvailable), [true, true, false, false, true, false]);
  assert.equal(list[3].currentBreak.endTime, '12:45');
  assert.equal(list[4].group, 'onLeave');
  assert.equal(rankBarbers(rows, null, 'salon').length, 5);
});

test('regular holds allow queuing, off-peak holds, breaks and ambiguous rows do not', () => {
  assert.equal(choice(times(held)).canJoinQueue, true);
  assert.equal(choice(times(slot)).isAvailable, true);
  for (const day of [times(held, 'OFF_PEAK'), times({ ...held, break: {} }),
    times({ ...held, unavailableReason: 'BARBER_ON_BREAK' }), times({ ...slot, canJoinQueue: true }),
    times({ ...slot, isAvailable: 'true' }), times({ ...held, canJoinQueue: false })]) {
    assert.equal(choice(day).canJoinQueue || choice(day).isAvailable, false);
  }
});
test('a mismatched date, branch, service, barber or missing flow cannot unlock booking', () => {
  for (const wrong of [{ date: '2099-03-10' }, { branchId: 'x' }, { services: [{ serviceId: 'other' }] },
    { barberId: 'x' }, { bookingFlow: undefined }]) assert.throws(() => choice({ ...times(), ...wrong }));
});

test('reads include the salon, profile, service ids and current token', async () => {
  const a = app({ get: () => ok({ ...times(), availableDates: [date] }), post: () => ok({}) });
  const service = a.load('services/bookingService').default;
  await service.getRecommendedBarbers('salon', 't');
  await service.getAvailableDates('p', ['a', 'b'], 't');
  await service.getAvailableSlots('p', date, ['a', 'b'], 't');
  await service.remindWhenBreakEnds('p', 't');
  assert.deepEqual(a.calls.map(c => c[1]), ['/api/customer/me/recommended-barbers',
    '/api/customer/barbers/p/available-dates', '/api/customer/barbers/p/available-slots',
    '/api/customer/barbers/p/break-reminder']);
  assert.equal(a.calls[0][2].params.branchId, 'salon');
  assert.equal(a.calls[1][2].params.serviceIds, 'a,b');
  assert.deepEqual(a.calls[2][2].params, { date, serviceIds: 'a,b' });
  assert.ok(a.calls.every(c => c.at(-1).headers.Authorization === 'Bearer t'));
});

test('review sends one ordinary booking on a rapid double tap and hides an early code', async () => {
  const a = app({ get: () => ok(times()), post: () => ok(confirmed) });
  const view = a.review();
  await Promise.all([view.submit(), view.submit()]);
  assert.deepEqual(a.calls.map(c => c[0]), ['get', 'post']);
  assert.deepEqual(a.calls[1].slice(1, 3), ['/api/bookings',
    { barberProfileId: 'p', serviceIds: ['s'], date, startTime: '10:00', expectedTotalAmount: 500 }]);
  assert.doesNotMatch(words(view.render()), /private-code/);
  assert.equal(a.alerts.length, 0);
});
test('off-peak explains the immediate simulated deposit and never starts another payment', async () => {
  const a = app({ get: () => ok(times(slot, 'OFF_PEAK')),
    post: () => ok({ ...confirmed, depositAmount: 150, status: 'PENDING_BARBER_APPROVAL' }) });
  const view = a.review(slot, 'OFF_PEAK');
  assert.match(words(view.render()), /not refunded if you cancel/);
  await view.submit();
  assert.equal(a.alerts.length, 0);
  assert.match(words(view.render()), /Deposit paid: Rs 150/);
  assert.doesNotMatch(words(view.render()), /private-code/);
  assert.equal(a.calls.length, 2);
});

for (const [label, changed] of Object.entries({
  held: times(held), taken: times({ ...slot, isAvailable: false }), duration: times({ ...slot, endTime: '11:00' }),
  late: times({ ...slot, endsAfterClosing: true }), flow: times(slot, 'OFF_PEAK'), readFailure: null,
})) {
  test('review sends no booking after a changed slot or failure - ' + label, async () => {
    const a = app({ get: () => ok(changed) });
    await a.review().submit();
    assert.deepEqual(a.calls.map(c => c[0]), ['get']);
    assert.equal(a.alerts.length, 1);
  });
}
test('account switch during slot verification sends nothing', async () => {
  const a = app({ get: url => { if (url.endsWith('/available-slots')) a.session.user = { id: 'next' }; return ok(times()); } });
  await a.review().submit();
  assert.equal(a.calls.length, 1);
  assert.equal(a.alerts.length, 0);
});
for (const [label, post] of Object.entries({
  queued: () => ok({ queued: true, queueId: wait.queueId, position: 2 }),
  existing: () => { throw { response: { status: 409, data: { error: {
    code: 'CUSTOMER_HAS_ACTIVE_BOOKING', details: { queueId: wait.queueId } } } } }; },
})) {
  test(label + ' queue is opened with its own id without paying', async () => {
    const a = app({ get: () => ok(times(held)), post });
    const view = a.review(held);
    await view.submit();
    assert.equal(nodes(view.render()).find(n => n.type?.name === 'QueueStatus').props.entry.queueId, wait.queueId);
    assert.deepEqual(a.calls.map(c => c[0]), ['get', 'post']);
  });
}

test('a timeout forces a complete recovery read before another request, including page two', async () => {
  const a = app({ get: (url, config) => {
    if (url.endsWith('/queue')) return ok(null);
    if (url.endsWith('/available-slots')) return ok(times());
    const { page } = config.params;
    return ok({ page, total: 101, totalPages: 2, bookings: page === 1
      ? Array.from({ length: 100 }, (_, n) => ({ _id: String(n), status: 'COMPLETED' }))
      : [confirmed] });
  }, post: () => { throw new Error('timeout'); } });
  await a.review().submit();
  await a.review().submit();
  assert.equal(a.alerts.at(-1)[0], 'Already submitted');
  assert.equal(a.calls.filter(c => c[0] === 'post').length, 1);
});

test('a waiting queue only reads its own entry, and promotion only reads the named booking', async () => {
  let data = wait;
  const a = app({ request: options => ok(options.url.endsWith('/q1') ? data : confirmed) });
  const { readQueue } = a.load(explore + 'QueueStatus');
  assert.deepEqual(await readQueue('token', 'q1'), { queue: wait });
  data = { ...wait, status: 'PROMOTED', promotedBookingId: 'visit' };
  assert.deepEqual((await readQueue('token', 'q1')).booking, confirmed);
  assert.deepEqual(a.calls.map(c => [c[1].method, c[1].url]), [
    ['GET', '/api/bookings/queue/q1'], ['GET', '/api/bookings/queue/q1'], ['GET', '/api/bookings/visit'],
  ]);
});
test('a wrong queue or promotion id and a waiting entry with a booking are refused', async () => {
  for (const data of [{ ...wait, queueId: 'other' }, { ...wait, promotedBookingId: 'visit' },
    { ...wait, status: 'PROMOTED', promotedBookingId: 'wrong' }, { ...wait, status: 'PROMOTED' }]) {
    const a = app({ request: options => ok(options.url.endsWith('/q1') ? data : confirmed) });
    await assert.rejects(a.load(explore + 'QueueStatus').readQueue('token', 'q1'));
  }
});
test('no queue differs from a malformed queue or failed read', async () => {
  for (const row of [null, wait, {}, { ...wait, position: 0 }, { ...wait, status: 'EXPIRED' }]) {
    const a = app({ get: () => ok(row) });
    const result = a.load(explore + 'QueueStatus').currentQueue('token');
    if (row === null || row === wait) assert.deepEqual(await result, row);
    else await assert.rejects(result);
  }
});
test('a server-removed queue entry directs the customer back to bookings', async () => {
  const a = app({ request: () => { throw { response: { status: 404 } }; } });
  assert.equal((await a.load(explore + 'QueueStatus').readQueue('token', 'q1')).unavailable, true);
});

for (const scenario of ['leave', 'switch', 'unmount', 'wrong reply']) {
  test('queue leave confirmation - ' + scenario, async () => {
    const a = app({ request: () => ok(wait), delete: () => ok({
      queueId: scenario === 'wrong reply' ? 'another' : 'q1', rebook: { salonId: 'salon' },
    }) });
    const view = a.mount(a.load(explore + 'QueueStatus').default, { token: 'token', entry: wait });
    const tree = expand(await settle(view));
    button(tree, 'Leave queue').props.onPress();
    const confirm = a.alerts[0][2][1].onPress;
    if (scenario === 'switch') a.session.token = 'next';
    if (scenario === 'unmount') view.unmount();
    await Promise.all([confirm(), confirm()]);
    const writes = a.calls.filter(c => c[0] === 'delete');
    assert.equal(writes.length, ['switch', 'unmount'].includes(scenario) ? 0 : 1);
    if (scenario === 'unmount') return;
    const after = expand(await settle(view));
    assert.equal(enabled(after, 'Choose another time'), scenario === 'leave');
    if (scenario === 'leave') {
      assert.equal(writes[0][1], '/api/bookings/queue/q1');
      assert.equal(a.calls.length, 2);
      assert.match(words(after), /You left the queue/);
    }
    if (scenario === 'wrong reply') assert.match(words(after), /not confirmed/);
  });
}

test('rebooking reloads current services and opens the picker, with no automatic post', async () => {
  const a = app({ get: url => ok(url.endsWith('/services') ? params.selectedServices : { _id: 'salon' }) });
  const rebook = a.load('utils/rebook').openRebook;
  const request = { salonId: 'salon', serviceIds: ['s'], barberId: 'p', date };
  assert.equal(await rebook(request, 'token'), true);
  assert.equal(a.routes[0][1].params.params.screen, 'BookingDetails');
  assert.equal(a.routes[0][1].params.params.params.preselectBarberId, 'p');
  assert.equal(await rebook({ ...request, serviceIds: ['gone'] }, 'token'), true);
  assert.equal(a.routes[1][1].params.params.screen, 'SalonDetails');
  assert.ok(a.calls.every(c => c[0] === 'get'));
});

test('owner saves only the two validated break fields for the chosen salon', async () => {
  const scope = { loaded: true, selectedId: 'salon' };
  const a = app({ put: (url, policy) => ok({ branchId: 'salon', policy }) }, {
    'store/useOwnerSalonStore': { __esModule: true, activeSalonId: state => state.selectedId,
      default: { getState: () => scope } },
  });
  const { saveBreakPolicy } = a.load('screens/Owner/BreakPolicyPanel');
  for (const [daily, min] of [['9','15'], ['60','61'], ['60','14'], ['30','45'], ['30.5','15']]) {
    await assert.rejects(saveBreakPolicy('token', 'salon', daily, min));
  }
  await assert.rejects(saveBreakPolicy('token', 'other', '90', '20'));
  await saveBreakPolicy('token', 'salon', '90', '20');
  assert.equal(a.calls.length, 1);
  assert.deepEqual(a.calls[0].slice(0,3), ['put', '/api/owner/salon/salon/policy',
    { maxBreakMinutesPerDay: 90, minBreakDuration: 20 }]);
});

test('an owner changing salons during the save gets no stale confirmation', async () => {
  const scope = { loaded: true, selectedId: 'salon' };
  const a = app({ put: (url, policy) => { scope.selectedId = 'other'; return ok({ branchId: 'salon', policy }); } }, {
    'store/useOwnerSalonStore': { __esModule: true, activeSalonId: state => state.selectedId,
      default: { getState: () => scope } },
  });
  await assert.rejects(a.load('screens/Owner/BreakPolicyPanel').saveBreakPolicy('token', 'salon', '90', '20'));
});

const active = { _id: 'now', status: 'ACTIVE', startTime: '10:30', endTime: '11:00' };
const future = { _id: 'later', status: 'UPCOMING', startTime: '13:00', endTime: '13:30' };
const today = { usedMinutes: 60, limitMinutes: 90, breaks: [active, future] };
const readBreaks = url => ok(url.endsWith('/today') ? today : url.endsWith('/active') ? active : { timeline: [] });
test('barber starts now or schedules later, double taps are serialized and refresh the timeline', async () => {
  const a = app({ get: readBreaks, post: (url, body) => ok({ _id: 'new', ...body }) });
  const store = a.load('store/useBarberStore').default;
  const start = store.getState().startBreak;
  const [one, two] = await Promise.all([start(20, 'Lunch'), start(20, 'Lunch')]);
  assert.equal(one.success, true);
  assert.equal(two.success, false);
  assert.equal((await start(30, 'Prayer', '14:15')).success, true);
  assert.deepEqual(a.calls.filter(c => c[0] === 'post').map(c => c[2]),
    [{ durationMinutes: 20, reason: 'Lunch' }, { durationMinutes: 30, reason: 'Prayer', startTime: '14:15' }]);
  assert.equal(store.getState().todayBreaks.limitMinutes, 90);
  assert.equal(store.getState().activeBreak._id, 'now');
  assert.equal(a.calls.filter(c => c[1].includes('/timeline')).length, 2);
});
test('active break ends and scheduled break cancels through distinct endpoints', async () => {
  const a = app({ get: readBreaks, delete: url => ok(url.endsWith('/active') ? active : future) });
  const store = a.load('store/useBarberStore').default.getState();
  await store.fetchTodayBreaks();
  assert.equal((await store.removeBreak({ ...active, _id: 'x' })).success, false);
  assert.equal((await store.removeBreak(active)).success, true);
  assert.equal((await store.removeBreak(future)).success, true);
  assert.deepEqual(a.calls.filter(c => c[0] === 'delete').map(c => c[1]),
    ['/api/barber/break/active', '/api/barber/break/later']);
});
test('break conflict shows the server reason and a different break cannot confirm a cancellation', async () => {
  const a = app({ get: readBreaks, delete: () => ok(active),
    post: () => { throw { response: { status: 409, data: { error: { message: 'Conflicts with booking' } } } }; } });
  const store = a.load('store/useBarberStore').default.getState();
  assert.equal((await store.startBreak(15, 'Rest')).error, 'Conflicts with booking');
  assert.equal((await store.removeBreak(future)).success, false);
});
test('barber change discards a late list of breaks', async () => {
  const a = app({ get: readBreaks });
  const store = a.load('store/useBarberStore').default;
  const read = store.getState().fetchTodayBreaks();
  a.session.user.id = 'another';
  await read;
  assert.equal(store.getState().todayBreaks, null);
});

test('selecting another date ignores late slots and keeps break times disabled', async () => {
  const later = '2099-01-06';
  let resolveFirst;
  const a = app({ get: (url, config) => {
    if (url.endsWith('/barbers')) return ok([{ _id: 'p', name: 'Ali', isAvailable: true }]);
    if (url.endsWith('recommended-barbers')) return ok({ groups: {} });
    if (url.endsWith('available-dates')) return ok({ barberId: 'p', bookingFlow: 'TIMER', availableDates: [date, later] });
    const day = config.params.date;
    if (day === date) return new Promise(resolve => { resolveFirst = resolve; });
    return ok({ ...times(), date: day, availableSlots: [
      { ...slot, isAvailable: false, unavailableReason: 'BARBER_ON_BREAK' }, heldSlot(),
    ] });
  } });
  function heldSlot() { return { ...held, startTime: '14:00', endTime: '14:30' }; }
  const view = a.mount(a.load(explore + 'BookingDetailsScreen').default, {
    navigation: a.navigation, route: { params: { ...params, preselectBarberId: 'p', preselectDate: date } },
  });
  let tree = await settle(view);
  assert.equal(enabled(tree, 'Continue'), false);
  pressables(tree).find(n => n.props.key === later).props.onPress();
  tree = await settle(view);
  resolveFirst(ok(times({ ...slot, startTime: '09:00' })));
  tree = await settle(view);
  assert.doesNotMatch(words(tree), /09:00/);
  assert.equal(button(tree, '10:00Break').props.disabled, true);
  button(tree, '14:00Queue').props.onPress();
  tree = await settle(view);
  button(tree, 'Continue').props.onPress();
  assert.equal(a.routes[0][1].selectedDate, later);
  assert.equal(a.routes[0][1].selectedSlot.canJoinQueue, true);
});

// ---------- off-peak: the deposit is paid before the request is sent ----------
test('off-peak: the main button only opens the deposit sheet, paying in it sends the request once', async () => {
  const a = app({ get: () => ok(times(slot, 'OFF_PEAK')), post: () => ok({ ...confirmed, depositAmount: 150, status: 'PENDING_BARBER_APPROVAL' }) });
  const { mount } = a;
  const view = a.review(slot, 'OFF_PEAK');
  await settle(view);
  const sheet = () => nodes(expand(view.render())).find(n => n.props?.accessibilityLabel === 'sheet-pay');
  assert.equal(sheet().props.accessibilityState.expanded, false);
  const main = pressables(expand(view.render())).find(n => words(n) === 'Pay deposit');
  assert.ok(main, 'the review button asks for the deposit');
  main.props.onPress();
  await settle(view);
  assert.equal(a.calls.filter(c => c[0] === 'post' && c[1] === '/api/bookings').length, 0, 'nothing is sent yet');
  assert.equal(sheet().props.accessibilityState.expanded, true);
  sheet().props.onPress(); sheet().props.onPress();
  await settle(view);
  assert.equal(a.calls.filter(c => c[0] === 'post' && c[1] === '/api/bookings').length, 1);
  void mount;
});

test('the deposit sheet checks the card, clears it and calls pay once', async () => {
  const { mount, react } = hookRuntime();
  const load = loader({ ...testMocks, react, 'react-native': { ...panelNative } });
  const paid = [];
  const view = mount(load('components/Customer/DepositSheet').default,
    { visible: true, amount: 150, busy: false, onClose() {}, onPay: () => paid.push(1) });
  const tree = () => expand(view.render());
  const input = label => nodes(tree()).find(n => n.type === 'TextInput' && n.props.accessibilityLabel === label);
  const payButton = () => pressables(tree()).find(n => /^Pay Rs\. 150/.test(words(n)));
  assert.match(words(tree()), /Rs\. 150/);
  assert.match(words(tree()), /refunded/);

  payButton().props.onPress();
  assert.equal(paid.length, 0);
  assert.match(words(tree()), /Enter the name as shown on the card/);

  input('Cardholder name').props.onChangeText('Ali Khan');
  input('Card number').props.onChangeText('4242424242424242');
  input('Expiry').props.onChangeText('1230');
  input('CVV').props.onChangeText('123');
  assert.equal(input('Card number').props.value, '4242 4242 4242 4242');
  assert.equal(input('Expiry').props.value, '12/30');
  payButton().props.onPress();
  assert.equal(paid.length, 1);
  assert.equal(input('Card number').props.value, '', 'card details are cleared after paying');
});
