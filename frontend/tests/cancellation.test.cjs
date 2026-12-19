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

const mocks = {
  '@expo/vector-icons': { Ionicons: 'Icon' },
  'navigation/navigationRef': { navigate() {} },
  'services/salonService': {},
  'services/barberSocket': { getBarberSocket: () => null },
};
const ok = data => ({ data: { success: true, data } });
const ID = 'b1';
const eligible = (extra = {}) => ({ bookingId: ID, status: 'CONFIRMED', eligible: true, code: null, reason: '', depositPaid: true,
  forfeitsDeposit: true, refundsDeposit: false, isLateCancel: false, ...extra });
const estimate = (extra = {}) => ({ bookingId: ID, bookingStatus: 'CONFIRMED', totalAmount: 800, cancellationEligible: true, code: null,
  depositPaid: true, currency: 'PKR', depositAmount: 240,
  forfeitedAmount: 240, estimatedRefundAmount: 0, refundPercentage: 0, isLateCancel: false, ...extra });
const cancelled = (extra = {}) => ({ bookingId: ID, status: 'CANCELLED', isLateCancel: false, depositForfeited: true,
  forfeitedAmount: 240, depositRefunded: false, refundedAmount: 0,
  rebook: { salonId: 'salon', barberId: 'p', date: '2099-01-05', serviceIds: ['s'] }, ...extra });

const util = loader(mocks)('utils/cancellation');

// ---------- helpers ----------
test('only statuses the server can cancel show a cancel button', () => {
  for (const status of ['PENDING_BARBER', 'PENDING_CUSTOMER', 'PENDING_BARBER_APPROVAL', 'CONFIRMED', 'PENDING']) {
    assert.equal(util.cancellableStatus(status), true);
  }
  for (const status of ['PENDING_CUSTOMER_RESCHEDULE', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'NO_SHOW', 'EXPIRED', '']) {
    assert.equal(util.cancellableStatus(status), false);
  }
});

test('reasons need 1 to 500 characters after trimming', () => {
  assert.equal(util.reasonOk('   '), false);
  assert.equal(util.reasonOk(' x '), true);
  assert.equal(util.reasonOk('a'.repeat(500)), true);
  assert.equal(util.reasonOk('a'.repeat(501)), false);
  assert.equal(util.reasonOk(null), false);
});

test('a paid deposit is described as not refunded, a late cancel is flagged', () => {
  const preview = util.readPreview(ID, eligible(), estimate());
  assert.match(util.previewText(preview), /Rs\. 240 is not refunded/);
  const late = util.readPreview(ID, eligible({ isLateCancel: true }), estimate({ isLateCancel: true }));
  assert.match(util.previewText(late), /late cancellation/);
});

test('a substituted booking shows the refund only when the server says so', () => {
  const refund = util.readPreview(ID, eligible({ forfeitsDeposit: false, refundsDeposit: true }),
    estimate({ forfeitedAmount: 0, estimatedRefundAmount: 240, refundPercentage: 100 }));
  assert.match(util.previewText(refund), /salon changed your barber.*refunds your deposit of Rs\. 240/);
  assert.equal(refund.forfeits, false);
});

test('nothing is charged before the deposit is paid', () => {
  const free = util.readPreview(ID, eligible({ status: 'PENDING_BARBER', depositPaid: false, forfeitsDeposit: false }),
    estimate({ bookingStatus: 'PENDING_BARBER', depositPaid: false, forfeitedAmount: 0 }));
  assert.match(util.previewText(free), /nothing is charged/);
});

test('refused cancellations use the server code and never claim money', () => {
  const blocked = util.readPreview(ID, eligible({ eligible: false, code: 'RESCHEDULE_PENDING', forfeitsDeposit: false }),
    estimate({ cancellationEligible: false, code: 'RESCHEDULE_PENDING', forfeitedAmount: 0 }));
  assert.equal(blocked.eligible, false);
  assert.match(util.previewText(blocked), /Accept or reject it first/);
  for (const code of ['ALREADY_STARTED', 'ALREADY_CANCELLED', 'ALREADY_COMPLETED', 'INVALID_STATE']) {
    assert.ok(util.refusalText(code).length > 10);
  }
});

test('mismatched, contradictory or wrongly priced previews are rejected', () => {
  assert.equal(util.readPreview(ID, { ...eligible(), bookingId: 'other' }, estimate()), null);
  assert.equal(util.readPreview(ID, eligible(), { ...estimate(), bookingId: 'other' }), null);
  assert.equal(util.readPreview(ID, eligible(), estimate({ cancellationEligible: false })), null);
  assert.equal(util.readPreview(ID, eligible({ refundsDeposit: true }), estimate()), null);
  assert.equal(util.readPreview(ID, eligible(), estimate({ forfeitedAmount: 100 })), null);
  assert.equal(util.readPreview(ID, eligible({ forfeitsDeposit: false, refundsDeposit: true }),
    estimate({ estimatedRefundAmount: 10 })), null);
  assert.equal(util.readPreview(ID, null, estimate()), null);
});

test('the saved result is described from the response alone', () => {
  assert.match(util.resultText(cancelled()), /Rs\. 240 is not refunded/);
  assert.match(util.resultText(cancelled({ depositForfeited: false, forfeitedAmount: 0, depositRefunded: true, refundedAmount: 240 })),
    /refund of Rs\. 240 was recorded/);
  assert.match(util.resultText(cancelled({ depositForfeited: false, forfeitedAmount: 0 })), /Nothing was charged/);
  const confirmed = util.readPreview(ID, eligible(), estimate());
  assert.equal(util.cancelVerified(ID, cancelled(), confirmed), true);
  assert.equal(util.cancelVerified(ID, cancelled({ bookingId: 'x' }), confirmed), false);
  assert.equal(util.cancelVerified(ID, cancelled({ status: 'CONFIRMED' }), confirmed), false);
  assert.equal(util.cancelVerified(ID, cancelled({ depositRefunded: true }), confirmed), false);
  assert.equal(util.cancelVerified(ID, null, confirmed), false);
});

test('refund state lines never promise a transfer', () => {
  assert.match(util.refundLine({ bookingId: ID, refundStatus: 'PENDING', refundAmount: 240 }, ID), /recorded.*Waiting/);
  assert.match(util.refundLine({ bookingId: ID, refundStatus: 'PROCESSED', refundAmount: 240 }, ID), /marked as processed/);
  assert.match(util.refundLine({ bookingId: ID, refundStatus: 'NOT_REFUNDABLE', forfeitedAmount: 240 }, ID), /not refunded/);
  assert.equal(util.refundLine({ bookingId: ID, refundStatus: 'NOT_INITIATED' }, ID), null);
  assert.equal(util.refundLine({ bookingId: ID, refundStatus: 'NOT_APPLICABLE' }, ID), null);
  assert.equal(util.refundLine({ bookingId: 'x', refundStatus: 'PENDING', refundAmount: 1 }, ID), null);
});

// ---------- service calls ----------
test('cancellation calls use the server routes and send only the reason', async () => {
  const calls = [];
  const api = {};
  for (const method of ['get', 'patch']) api[method] = async (...args) => { calls.push([method, ...args]); return ok({}); };
  const service = loader({ ...mocks, 'services/api': api })('services/bookingService').default;
  await service.getCancellationEligibility(ID, 't');
  await service.getRefundEstimate(ID, 't');
  await service.getRefundStatus(ID, 't');
  await service.cancelBooking(ID, 'Change of plans', 't');
  assert.deepEqual(calls.map(c => [c[0], c[1]]), [
    ['get', '/api/bookings/b1/cancellation-eligibility'], ['get', '/api/bookings/b1/calculate-refund'],
    ['get', '/api/bookings/b1/refund-status'], ['patch', '/api/bookings/b1/cancel'],
  ]);
  assert.deepEqual(calls[3][2], { reason: 'Change of plans' });
  assert.equal(calls[3][3].headers.Authorization, 'Bearer t');
});

// ---------- notification routes ----------
test('customer notices about a changed appointment open that appointment', () => {
  const { routeOrInbox } = loader(mocks)('utils/noticeRoute');
  const id = 'a'.repeat(24);
  for (const type of ['BOOKING_SUBSTITUTED', 'BOOKING_CANCELLED_BY_SALON', 'RESCHEDULE_ACCEPTED', 'RESCHEDULE_REJECTED']) {
    const route = routeOrInbox({ _id: 'c'.repeat(24), userId: 'me', type, bookingId: id,
      sentAt: '2026-12-18T02:00:00Z' }, ['CUSTOMER'], 'me');
    assert.equal(route[1].params.appointment.bookingId, id, type);
  }
});

test('a barber opens the inbox for a booking that moved to another barber', () => {
  const { routeOrInbox } = loader(mocks)('utils/noticeRoute');
  const route = routeOrInbox({ _id: 'c'.repeat(24), userId: 'me', type: 'BOOKING_REASSIGNED',
    bookingId: 'a'.repeat(24) }, ['BARBER'], 'me');
  assert.equal(route[1].screen, 'Notifications');
});

// ---------- cancel panel ----------
function panel(server = {}, extra = {}) {
  const { mount, react } = hookRuntime();
  const session = { user: { id: 'me' }, token: 'token' };
  const auth = select => select(session);
  auth.getState = () => session;
  const calls = [], rebooks = [], changed = [];
  const api = {};
  for (const method of ['get', 'patch']) {
    api[method] = async (url, ...rest) => {
      calls.push([method, url, ...rest]);
      const handler = server[method + ':' + url.split('/').pop()];
      if (!handler) throw new Error('Unexpected ' + method + ' ' + url);
      return handler();
    };
  }
  const load = loader({ ...mocks, react, 'react-native': { ...native, Modal: 'Modal', TextInput: 'TextInput' },
    'store/useAuthStore': auth, 'services/api': api,
    'utils/rebook': { openRebook: async (...args) => { rebooks.push(args); return true; } }, ...extra });
  const Cancel = load('screens/Customer/Bookings/CancelBooking').default;
  const props = { bookingId: ID, account: 'me', onChanged: () => changed.push(1) };
  const view = mount(Cancel, props);
  return { view, calls, rebooks, changed, session, props };
}
const normal = { 'get:cancellation-eligibility': () => ok(eligible()), 'get:calculate-refund': () => ok(estimate()) };
const find = (tree, kind) => nodes(tree).filter(node => node.type === kind);
const input = tree => find(tree, 'TextInput')[0];
const open = async p => { let tree = p.view.render(); button(tree, 'Cancel booking').props.onPress(); return settle(p.view); };

test('opening the panel only reads the terms and writes nothing', async () => {
  const p = panel(normal);
  const tree = await open(p);
  assert.match(words(tree), /Rs\. 240 is not refunded/);
  assert.equal(p.calls.filter(c => c[0] === 'patch').length, 0);
  assert.equal(enabled(tree, 'Cancel and lose deposit'), false, 'a reason is required');
});

test('confirming cancels once with the trimmed reason and shows the saved outcome', async () => {
  const p = panel({ ...normal, 'patch:cancel': () => ok(cancelled()) });
  let tree = await open(p);
  input(tree).props.onChangeText('  Change of plans  ');
  tree = await settle(p.view);
  assert.equal(enabled(tree, 'Cancel and lose deposit'), true);
  const press = button(tree, 'Cancel and lose deposit').props.onPress;
  await Promise.all([press(), press()]);
  const writes = p.calls.filter(c => c[0] === 'patch');
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0][2], { reason: 'Change of plans' });
  tree = await settle(p.view);
  assert.match(words(tree), /Booking cancelled\. Your deposit of Rs\. 240 is not refunded/);
  assert.equal(p.changed.length, 0, 'the list refreshes only after the panel closes');
  button(tree, 'Done').props.onPress();
  assert.equal(p.changed.length, 1);
});

test('terms that change before confirming are shown again and nothing is sent', async () => {
  let late = false;
  const p = panel({ 'get:cancellation-eligibility': () => ok(eligible({ isLateCancel: late })),
    'get:calculate-refund': () => ok(estimate({ isLateCancel: late })), 'patch:cancel': () => ok(cancelled()) });
  let tree = await open(p);
  input(tree).props.onChangeText('Running late');
  tree = await settle(p.view);
  late = true;
  await button(tree, 'Cancel and lose deposit').props.onPress();
  tree = await settle(p.view);
  assert.equal(p.calls.filter(c => c[0] === 'patch').length, 0);
  assert.match(words(tree), /terms changed/);
  assert.match(words(tree), /late cancellation/);
});

test('a blocked booking offers no cancel button and no reason field', async () => {
  const p = panel({ 'get:cancellation-eligibility': () => ok(eligible({ eligible: false, code: 'RESCHEDULE_PENDING',
    forfeitsDeposit: false })), 'get:calculate-refund': () => ok(estimate({ cancellationEligible: false,
    code: 'RESCHEDULE_PENDING', forfeitedAmount: 0 })) });
  const tree = await open(p);
  assert.match(words(tree), /Accept or reject it first/);
  assert.equal(input(tree), undefined);
  assert.equal(button(tree, 'Confirm cancellation'), undefined);
  assert.equal(button(tree, 'Cancel and lose deposit'), undefined);
});

test('a preview for another booking is refused', async () => {
  const p = panel({ 'get:cancellation-eligibility': () => ok(eligible({ bookingId: 'other' })),
    'get:calculate-refund': () => ok(estimate()) });
  const tree = await open(p);
  assert.match(words(tree), /Could not confirm the cancellation terms/);
  assert.equal(input(tree), undefined);
});

test('a lost reply is reported as uncertain and is not repeated', async () => {
  const lost = Object.assign(new Error('Network Error'), { isAxiosError: true });
  const p = panel({ ...normal, 'patch:cancel': () => { throw lost; } });
  let tree = await open(p);
  input(tree).props.onChangeText('Plans changed');
  tree = await settle(p.view);
  await button(tree, 'Cancel and lose deposit').props.onPress();
  tree = await settle(p.view);
  assert.match(words(tree), /Result uncertain/);
  assert.equal(p.calls.filter(c => c[0] === 'patch').length, 1);
  assert.equal(p.changed.length, 0);
  button(tree, 'Close and refresh My Bookings').props.onPress();
  assert.equal(p.changed.length, 1, 'the list is reloaded so it shows the saved state');
});

test('a reply for another booking is not shown as success', async () => {
  const p = panel({ ...normal, 'patch:cancel': () => ok(cancelled({ bookingId: 'other' })) });
  let tree = await open(p);
  input(tree).props.onChangeText('Plans changed');
  tree = await settle(p.view);
  await button(tree, 'Cancel and lose deposit').props.onPress();
  tree = await settle(p.view);
  assert.doesNotMatch(words(tree), /Booking cancelled\./);
  assert.match(words(tree), /could not be confirmed/);
});

test('switching account during the write hides the result', async () => {
  const p = panel({ ...normal, 'patch:cancel': () => ok(cancelled()) });
  let tree = await open(p);
  input(tree).props.onChangeText('Plans changed');
  tree = await settle(p.view);
  const pending = button(tree, 'Cancel and lose deposit').props.onPress();
  p.session.user = { id: 'other' };
  p.session.token = 'other';
  await pending;
  tree = await settle(p.view);
  assert.doesNotMatch(words(tree), /Booking cancelled\./);
});

test('book again reopens the slot picker with the saved selection', async () => {
  const p = panel({ ...normal, 'patch:cancel': () => ok(cancelled()) });
  let tree = await open(p);
  input(tree).props.onChangeText('Plans changed');
  tree = await settle(p.view);
  await button(tree, 'Cancel and lose deposit').props.onPress();
  tree = await settle(p.view);
  await button(tree, 'Book again').props.onPress();
  assert.equal(p.rebooks.length, 1);
  assert.deepEqual(p.rebooks[0][0], cancelled().rebook);
  assert.equal(p.rebooks[0][2](), true, 'the rebook check does not depend on the panel being mounted');
  assert.equal(p.changed.length, 1);
});

test('a refund after a salon substitution is worded from the server answer', async () => {
  const p = panel({ 'get:cancellation-eligibility': () => ok(eligible({ forfeitsDeposit: false, refundsDeposit: true })),
    'get:calculate-refund': () => ok(estimate({ forfeitedAmount: 0, estimatedRefundAmount: 240, refundPercentage: 100 })),
    'patch:cancel': () => ok(cancelled({ depositForfeited: false, forfeitedAmount: 0, depositRefunded: true,
      refundedAmount: 240 })) });
  let tree = await open(p);
  assert.match(words(tree), /salon changed your barber/);
  input(tree).props.onChangeText('New barber is not for me');
  tree = await settle(p.view);
  assert.equal(enabled(tree, 'Confirm cancellation'), true);
  await button(tree, 'Confirm cancellation').props.onPress();
  tree = await settle(p.view);
  assert.match(words(tree), /refund of Rs\. 240 was recorded/);
});

// ---------- Review findings ----------
const unpaid = [{ status: 'PENDING_BARBER', depositPaid: false, forfeitsDeposit: false },
  { bookingStatus: 'PENDING_BARBER', depositPaid: false, forfeitedAmount: 0 }];
const refundable = [{ forfeitsDeposit: false, refundsDeposit: true },
  { forfeitedAmount: 0, estimatedRefundAmount: 240, refundPercentage: 100 }];
const read = (a = {}, b = {}) => util.readPreview(ID, eligible(a), estimate(b));
const submit = tree => button(tree, 'Cancel and lose deposit') || button(tree, 'Confirm cancellation');
const writes = p => p.calls.filter(c => c[0] === 'patch').length;
async function ready(p, reason = 'Plans changed') {
  const tree = await open(p);
  input(tree).props.onChangeText(reason);
  return settle(p.view);
}

// 1. Previews
test('the three real outcomes are accepted and kept apart', () => {
  assert.deepEqual([read().forfeits, read().refunds, read().deposit], [true, false, 240]);
  const refund = read(...refundable);
  assert.deepEqual([refund.forfeits, refund.refunds, refund.deposit], [false, true, 240]);
  const free = read(...unpaid);
  assert.deepEqual([free.forfeits, free.refunds, free.depositPaid], [false, false, false]);
});

for (const [name, a, b] of [
  ['unpaid against a paid, forfeited estimate', { depositPaid: false, forfeitsDeposit: false }, {}],
  ['different status', {}, { bookingStatus: 'PENDING_BARBER_APPROVAL' }],
  ['no status', { status: undefined }, { bookingStatus: undefined }],
  ['different late state', { isLateCancel: true }, {}],
  ['missing late state', { isLateCancel: undefined }, { isLateCancel: undefined }],
  ['missing deposit state', { depositPaid: undefined }, { depositPaid: undefined }],
  ['eligibility that is not a boolean', { eligible: 'true' }, { cancellationEligible: 'true' }],
  ['different refusal codes', { eligible: false, code: 'ALREADY_STARTED', forfeitsDeposit: false }, { cancellationEligible: false, code: 'INVALID_STATE', forfeitedAmount: 0 }],
  ['paid with no outcome', { forfeitsDeposit: false }, { forfeitedAmount: 0 }],
  ['forfeit against a refund estimate', {}, refundable[1]],
  ['refund against a forfeit estimate', refundable[0], {}],
  ['forfeit that also refunds money', {}, { estimatedRefundAmount: 240 }],
  ['refund inside the late window', { ...refundable[0], isLateCancel: true }, { ...refundable[1], isLateCancel: true }],
  ['refund with the wrong percentage', refundable[0], { ...refundable[1], refundPercentage: 0 }],
  ['unpaid but money is lost', unpaid[0], { ...unpaid[1], forfeitedAmount: 240 }],
  ['refused but money is lost', { eligible: false, code: 'ALREADY_STARTED', forfeitsDeposit: false }, { cancellationEligible: false, code: 'ALREADY_STARTED' }],
  ['another currency', {}, { currency: 'USD' }],
  ['no currency', {}, { currency: undefined }],
  ['a deposit above the total', {}, { totalAmount: 100 }],
]) test('a preview is refused: ' + name, () => assert.equal(read(a, b), null));

for (const field of ['depositAmount', 'forfeitedAmount', 'estimatedRefundAmount', 'totalAmount']) {
  for (const value of [undefined, null, '240', -240, NaN, Infinity]) {
    test('a preview is refused when ' + field + ' is ' + String(value) + ' (' + typeof value + ')', () => {
      assert.equal(read({}, { [field]: value }), null);
      assert.equal(read(unpaid[0], { ...unpaid[1], [field]: value }), null);
    });
  }
}

test('paisa rounding does not refuse a matching preview', () => {
  assert.ok(read({}, { depositAmount: 249.9, forfeitedAmount: 249.89999999999998 }));
});

test('a contradictory preview blocks cancelling and offers a refresh', async () => {
  let wrong = true;
  const p = panel({ ...normal, 'get:calculate-refund': () => ok(estimate(wrong ? { depositPaid: false } : {})) });
  let tree = await open(p);
  assert.equal(submit(tree), undefined);
  assert.equal(input(tree), undefined);
  assert.match(words(tree), /Refresh/);
  wrong = false;
  button(tree, 'Refresh').props.onPress();
  tree = await settle(p.view);
  assert.match(words(tree), /Rs\. 240 is not refunded/);
  assert.equal(writes(p), 0);
});

// 2. Confirmation
for (const [name, over] of [
  ['only an id and status', null],
  ['no forfeited flag', { depositForfeited: undefined }], ['no refunded flag', { depositRefunded: undefined }],
  ['text flags', { depositForfeited: 'true' }], ['no late flag', { isLateCancel: undefined }],
  ['no forfeited amount', { forfeitedAmount: undefined }], ['no refunded amount', { refundedAmount: null }],
  ['another amount', { forfeitedAmount: 100 }], ['a negative amount', { forfeitedAmount: -240 }],
  ['money in both outcomes', { refundedAmount: 240 }],
  ['no outcome for a paid deposit', { depositForfeited: false, forfeitedAmount: 0 }],
  ['a refund instead of a forfeit', { depositForfeited: false, forfeitedAmount: 0, depositRefunded: true, refundedAmount: 240 }],
  ['a late cancel that was not previewed', { isLateCancel: true }],
]) test('a saved reply with ' + name + ' claims no money outcome and cannot be sent again', async () => {
  const reply = over ? cancelled(over) : { bookingId: ID, status: 'CANCELLED' };
  const p = panel({ ...normal, 'patch:cancel': () => ok(reply) });
  let tree = await ready(p);
  const press = submit(tree).props.onPress;
  await press();
  tree = await settle(p.view);
  assert.equal(submit(tree), undefined);
  assert.doesNotMatch(words(tree), /charged|not refunded|was recorded/);
  assert.match(words(tree), /may already be cancelled/);
  assert.match(words(tree), /My Bookings/);
  await press();
  assert.equal(writes(p), 1);
});

test('result words never invent an outcome or an immediate transfer', () => {
  assert.doesNotMatch(util.resultText({ bookingId: ID, status: 'CANCELLED' }), /charged|Rs\./);
  assert.doesNotMatch(util.resultText(cancelled({ forfeitedAmount: undefined })), /Rs\. 0/);
  assert.match(util.resultText(cancelled({ depositForfeited: false, forfeitedAmount: 0, depositRefunded: true, refundedAmount: 240 })), /recorded.*pending/);
  assert.match(util.previewText(read(...refundable)), /pending/);
  assert.doesNotMatch(util.refundLine({ bookingId: ID, refundStatus: 'NOT_REFUNDABLE' }, ID), /Rs\./);
  assert.match(util.refundLine({ bookingId: ID, refundStatus: 'PENDING', refundAmount: null }, ID), /^Refund recorded\./);
});

test('an unpaid booking still cancels with nothing charged', async () => {
  const p = panel({ 'get:cancellation-eligibility': () => ok(eligible(unpaid[0])), 'get:calculate-refund': () => ok(estimate(unpaid[1])),
    'patch:cancel': () => ok(cancelled({ depositForfeited: false, forfeitedAmount: 0 })) });
  await submit(await ready(p)).props.onPress();
  assert.match(words(await settle(p.view)), /Booking cancelled\. Nothing was charged/);
});

// 3. Uncertain writes
const failure = (status, code) => Object.assign(new Error('failed'), { isAxiosError: true,
  ...(status && { response: { status, data: { success: false, message: 'Server words', ...(code && { error: { code, message: 'Server words' } }) } } }) });
for (const [name, make] of [
  ['a timeout', () => Object.assign(new Error('timeout of 10000ms exceeded'), { isAxiosError: true, code: 'ECONNABORTED' })],
  ['a lost response', () => failure()], ['HTTP 500', () => failure(500)], ['HTTP 503', () => failure(503)], ['HTTP 408', () => failure(408)],
]) test('after ' + name + ' a second tap sends nothing and the way out refreshes My Bookings', async () => {
  const p = panel({ ...normal, 'patch:cancel': () => { throw make(); } });
  let tree = await ready(p);
  const press = submit(tree).props.onPress;
  await press();
  tree = await settle(p.view);
  if (submit(tree)) await submit(tree).props.onPress();
  await press();
  tree = await settle(p.view);
  assert.equal(writes(p), 1);
  assert.equal(submit(tree), undefined);
  assert.equal(input(tree), undefined);
  assert.equal(button(tree, 'Keep booking'), undefined);
  assert.match(words(tree), /uncertain/);
  assert.equal(p.changed.length, 0);
  button(tree, 'Close and refresh My Bookings').props.onPress();
  assert.equal(p.changed.length, 1);
  assert.equal(writes(p), 1);
});

test('a reply that is not a success is uncertain', async () => {
  const p = panel({ ...normal, 'patch:cancel': () => ({ data: { success: false } }) });
  await submit(await ready(p)).props.onPress();
  assert.ok(button(await settle(p.view), 'Close and refresh My Bookings'));
});

test('a rejected reason can be corrected and sent again', async () => {
  let tries = 0;
  const p = panel({ ...normal, 'patch:cancel': () => { if (++tries === 1) throw failure(400); return ok(cancelled()); } });
  let tree = await ready(p);
  await submit(tree).props.onPress();
  tree = await settle(p.view);
  assert.match(words(tree), /Server words/);
  input(tree).props.onChangeText('A better reason');
  tree = await settle(p.view);
  await submit(tree).props.onPress();
  assert.match(words(await settle(p.view)), /not refunded/);
  assert.equal(writes(p), 2);
});

for (const [status, code] of [[409, 'ALREADY_CANCELLED'], [409], [404], [403]]) {
  test('a refusal ' + status + ' ' + (code || '') + ' is shown and not sent again', async () => {
    const p = panel({ ...normal, 'patch:cancel': () => { throw failure(status, code); } });
    let tree = await ready(p);
    const press = submit(tree).props.onPress;
    await press();
    tree = await settle(p.view);
    assert.match(words(tree), /Server words/);
    assert.equal(submit(tree), undefined);
    await press();
    assert.equal(writes(p), 1);
    button(tree, 'Close and refresh My Bookings').props.onPress();
    assert.equal(p.changed.length, 1);
  });
}

// 4. Accounts, bookings and token refresh
const later = () => { let release; const promise = new Promise(r => { release = r; }); return { promise, release }; };

test('a token refresh while the terms load does not leave the panel loading', async () => {
  const wait = later();
  const p = panel({ ...normal, 'get:calculate-refund': () => wait.promise });
  await open(p);
  p.session.token = 'refreshed';
  wait.release(ok(estimate()));
  const tree = await settle(p.view);
  assert.equal(find(tree, 'ActivityIndicator').length, 0);
  assert.match(words(tree), /Rs\. 240 is not refunded/);
});

test('a token refresh during the write still shows the saved result, and the write uses the newest token', async () => {
  const p = panel({ ...normal, 'patch:cancel': () => { p.session.token = 'newer'; return ok(cancelled()); } });
  const tree = await ready(p);
  p.session.token = 'refreshed';
  await submit(tree).props.onPress();
  assert.match(words(await settle(p.view)), /Booking cancelled\. Your deposit/);
  assert.equal(p.calls.find(c => c[0] === 'patch')[3].headers.Authorization, 'Bearer refreshed');
});

test('another account cannot send a cancellation opened by the first', async () => {
  const p = panel({ ...normal, 'patch:cancel': () => ok(cancelled()) });
  const tree = await ready(p);
  p.session.user = { id: 'other' };
  await submit(tree).props.onPress();
  assert.equal(p.calls.length, 2);
});

test('an account switch while loading ends the spinner and shows no terms', async () => {
  const wait = later();
  const p = panel({ ...normal, 'get:calculate-refund': () => wait.promise });
  await open(p);
  p.session.user = { id: 'other' };
  wait.release(ok(estimate()));
  const tree = await settle(p.view);
  assert.equal(find(tree, 'ActivityIndicator').length, 0);
  assert.doesNotMatch(words(tree), /Rs\./);
});

test('a switch during the write locks the panel instead of offering the button again', async () => {
  const p = panel({ ...normal, 'patch:cancel': () => { p.session.user = { id: 'other' }; return ok(cancelled()); } });
  await submit(await ready(p)).props.onPress();
  p.session.user = { id: 'me' };
  assert.equal(submit(await settle(p.view)), undefined);
});

test('late terms or results of one booking never appear on another', async () => {
  const terms = later(), write = later();
  const p = panel({ ...normal, 'get:calculate-refund': () => terms.promise });
  await open(p);
  p.props.bookingId = 'b2';
  await settle(p.view);
  terms.release(ok(estimate()));
  let tree = await settle(p.view);
  assert.equal(find(tree, 'Modal')[0].props.visible, false);
  assert.doesNotMatch(words(tree), /Rs\./);

  const q = panel({ ...normal, 'patch:cancel': () => write.promise });
  const pending = submit(await ready(q)).props.onPress();
  await settle(q.view);
  q.props.bookingId = 'b2';
  await settle(q.view);
  write.release(ok(cancelled()));
  await pending;
  tree = await settle(q.view);
  assert.equal(find(tree, 'Modal')[0].props.visible, false);
  assert.doesNotMatch(words(tree), /Booking cancelled|uncertain/);
});

test('a refund line never moves to another booking', async () => {
  const { mount, react } = hookRuntime();
  const session = { user: { id: 'me' }, token: 't' };
  const auth = Object.assign(select => select(session), { getState: () => session });
  let fail = false;
  const api = { get: async () => { if (fail) throw new Error('offline'); return ok({ bookingId: ID, refundStatus: 'PENDING', refundAmount: 240 }); } };
  const { RefundNote } = loader({ ...mocks, react, 'react-native': { ...native, Modal: 'Modal', TextInput: 'TextInput' },
    'store/useAuthStore': auth, 'services/api': api, 'utils/rebook': {} })('screens/Customer/Bookings/CancelBooking');
  const props = { bookingId: ID, account: 'me' };
  const view = mount(RefundNote, props);
  assert.match(words(await settle(view)), /Refund Rs\. 240/);
  fail = true; props.bookingId = 'b2';
  assert.equal(view.render(), null);
  assert.equal(await settle(view), null);
});
