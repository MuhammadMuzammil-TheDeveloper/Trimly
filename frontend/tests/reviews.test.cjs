const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const babel = require('@babel/core');
const { toastOf } = require('./support/ui.cjs');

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

const A = 'a'.repeat(24), B = 'b'.repeat(24), bookingId = '1'.repeat(24), reviewId = '2'.repeat(24);
const now = Date.now();
const iso = ms => new Date(now + ms).toISOString();
const hour = 3600000;
const visit = { _id: bookingId, statusId: { name: 'COMPLETED' }, completedAt: iso(-hour), canReview: true, review: null };
const review = { _id: reviewId, bookingId, rating: 4, comment: 'Good cut', canEdit: true,
  editableUntil: iso(23 * hour), createdAt: iso(-hour) };
const stats = { totalRatings: 13, averageRating: 4.38 };
const response = data => ({ data: { success: true, data } });
const page = { page: 1, totalPages: 2, stats, reviews: [review] };
const tick = () => new Promise(resolve => setImmediate(resolve));
const services = api => loader({ 'services/api': api })('services/reviewService');
const { canEdit, reviewAction, reviewDate, ratingSummary } = services({});
const body = { bookingId, rating: 4, comment: 'Good cut' };

test('only eligible completed visits can be reviewed, including the exact 14 day boundary', () => {
  assert.equal(reviewAction(visit, now), 'create');
  assert.equal(reviewAction({ ...visit, completedAt: iso(-336 * hour) }, now), 'create');
  for (const patch of [{ canReview: false }, { canReview: undefined }, { statusId: { name: 'CANCELLED' } },
    { completedAt: iso(-336 * hour - 1) }, { _id: null }, { review }]) {
    assert.equal(reviewAction({ ...visit, ...patch }, now), null);
  }
});
test('saved reviews use both booking and review permissions and stop at editableUntil', () => {
  const saved = { ...visit, review, canEditReview: true, canReview: false };
  assert.equal(reviewAction(saved, now), 'edit');
  assert.equal(reviewAction({ ...saved, canEditReview: false }, now), null);
  assert.equal(reviewAction({ ...saved, review: { ...review, bookingId: B } }, now), null);
  assert.equal(canEdit({ ...review, canEdit: false }, now), false);
  assert.equal(canEdit({ ...review, editableUntil: 'invalid' }, now), false);
  assert.equal(canEdit(review, now + 23 * hour), false);
  assert.equal(reviewAction(saved, now + 23 * hour), null);
});
test('display distinguishes missing stats, zero reviews and a server-wide rating', () => {
  assert.equal(ratingSummary(null), 'Rating unavailable');
  assert.equal(ratingSummary({ totalRatings: 0 }), 'No ratings yet');
  assert.equal(ratingSummary(stats), '4.38/5 · 13 ratings');
  assert.equal(reviewDate('bad date'), '');
  assert.match(reviewDate('2026-01-01T20:00:00Z'), /2 Jan 2026/);
});
test('POST and PATCH use the correct identifiers and fields, and edits can clear comments', async () => {
  const calls = [];
  const api = services({
    post: (...a) => { calls.push(a); return response(review); },
    patch: (...a) => { calls.push(a); return response({ ...review, comment: '' }); },
  }).default;
  await api.submitReview({ ...body, comment: ' Good cut ', customerId: B }, 'token');
  await api.submitReview({ ...body, comment: '  ' }, 'token', reviewId);
  const headers = { headers: { Authorization: 'Bearer token' } };
  assert.deepEqual(calls, [['/api/reviews', body, headers],
    ['/api/reviews/' + reviewId, { rating: 4, comment: '' }, headers]]);
});
test('invalid draft, missing token and invalid ID send nothing', async () => {
  let sent = 0;
  const send = () => { sent++; };
  const api = services({ post: send, patch: send }).default;
  for (const rating of [0, 4.5, '4', 6, NaN]) await assert.rejects(api.submitReview({ ...body, rating }, 'token'));
  await assert.rejects(api.submitReview({ ...body, comment: 'x'.repeat(501) }, 'token'));
  await assert.rejects(api.submitReview({ ...body, bookingId: '' }, 'token'));
  await assert.rejects(api.submitReview(body, 'token', ''));
  await assert.rejects(api.submitReview(body, ''));
  assert.equal(sent, 0);
});
test('one and five stars and 500 characters are accepted', async () => {
  const api = services({ post: (_, data) => response({ ...review, ...data }) }).default;
  for (const rating of [1, 5]) await api.submitReview({ ...body, rating, comment: 'a'.repeat(500) }, 'x');
});
test('a mismatched or unconfirmed response never acknowledges a save', async () => {
  for (const reply of [response(null), response({ ...review, bookingId: B }),
    response({ ...review, rating: 3 }), response({ ...review, comment: 'stale' }),
    response({ ...review, _id: '' }), { data: { success: 'true', data: review } }]) {
    await assert.rejects(services({ post: () => reply }).default.submitReview(body, 'x'));
  }
  await assert.rejects(services({ patch: () => response({ ...review, _id: A }) }).default.submitReview(body, 'x', reviewId));
});
for (const [kind, url] of [
  ['mine', '/api/customer/me/reviews'], ['barber', '/api/customer/barbers/' + A + '/reviews'],
  ['salon', '/api/customer/salons/' + A + '/reviews'], ['owner', '/api/owner/reviews'],
]) test(kind + ' list uses its own endpoint, pagination and only display fields', async () => {
  const row = { ...review, branchId: A, customerId: { email: 'private' }, aiSentiment: 'HIDDEN' };
  const api = services({ get: (path, config) => {
    assert.equal(path, url);
    assert.equal(config.headers.Authorization, 'Bearer token');
    assert.deepEqual(config.params, { page: 2, limit: 10, ...(kind === 'owner' ? { branchId: A } : {}) });
    const pagination = { page: 2, totalPages: 3 };
    return response({ stats, salonId: A, ...(kind === 'salon' ? { pagination } : pagination),
      reviews: [row, row, { ...row, _id: B, deletedAt: iso(-1) }] });
  } }).default;
  const data = await api.list(kind, kind === 'mine' ? undefined : A, 'token', 2);
  assert.equal(data.reviews.length, 1);
  assert.equal(data.totalPages, 3);
  assert.equal(data.reviews[0].customerId, undefined);
  assert.equal(data.reviews[0].aiSentiment, undefined);
  assert.equal(data.reviews[0].bookingId, kind === 'mine' ? bookingId : undefined);
});
test('unselected branches, missing credentials and invalid destinations send no requests', async () => {
  let calls = 0;
  const api = services({ get: () => { calls++; } }).default;
  await assert.rejects(api.list('owner', '', 't'));
  await assert.rejects(api.list('mine', null, ''));
  await assert.rejects(api.list('salon', '../', 't'));
  await assert.rejects(api.list('invalid', A, 't'));
  assert.equal(calls, 0);
});
test('wrong salon, branch and page are rejected, empty results are valid', async () => {
  const api = services({ get: () => response({ ...page, salonId: B, reviews: [{ ...review, branchId: B }] }) }).default;
  await assert.rejects(api.list('owner', A, 't'));
  await assert.rejects(api.list('salon', A, 't'));
  await assert.rejects(api.list('mine', null, 't', 2));
  const empty = await services({ get: () => response({ page: 1, reviews: [], totalPages: 0 }) })
    .default.list('mine', null, 't');
  assert.deepEqual(empty.reviews, []);
});

// Hook double for native screen callbacks. Effects run after the first render.
function harness(api, mocks = {}) {
  let index = 0;
  const slots = [], effects = [], cleanup = [], alerts = [];
  const react = {
    ...require('react'),
    useState(initial) {
      const i = index++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value; }];
    },
    useCallback(fn, deps) {
      const i = index++;
      if (!slots[i] || deps.some((d, j) => d !== slots[i].deps[j])) slots[i] = { fn, deps };
      return slots[i].fn;
    },
    useRef(value) { return react.useState({ current: value })[0]; },
    useEffect(fn, deps) {
      const i = index++;
      if (!slots[i] || deps.some((d, j) => d !== slots[i][j])) {
        slots[i] = deps;
        effects.push(() => { cleanup[i]?.(); cleanup[i] = fn(); });
      }
    },
  };
  const auth = { token: 'token', user: { id: A, roles: ['SALON_OWNER'] } };
  const branch = { selectedId: A, loaded: true };
  const store = state => Object.assign(selector => selector ? selector(state) : state, { getState: () => state });
  const load = loader({
    react,
    'services/api': api,
    'store/useAuthStore': store(auth),
    'store/useOwnerSalonStore': { __esModule: true, default: store(branch), activeSalonId: state => state.selectedId },
    'react-native': {
      Alert: { alert: (...args) => alerts.push(args) }, Platform: { OS: 'android' },
      StyleSheet: { create: s => s },
      ...Object.fromEntries('View ScrollView Text Modal TextInput KeyboardAvoidingView Pressable ActivityIndicator TouchableOpacity RefreshControl'.split(' ').map(k => [k, k])),
    },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    '@react-navigation/native': {
      useFocusEffect: fn => react.useEffect(fn, [fn]), useNavigation: () => ({}),
    },
    'screens/Customer/Explore/QueueStatus': { QueueCard: 'QueueCard' },
    // The cancel panel has its own tests in cancellation.test.cjs.
    'screens/Customer/Bookings/CancelBooking': { __esModule: true, default: () => null, RefundNote: () => null },
    'services/barberSocket': { getBarberSocket: () => null },
    // Read receipts have their own tests in reviewRequests.test.cjs.
    'store/useNotificationStore': { __esModule: true, default: { getState: () => ({}) } },
    'services/appointmentActions': { paymentOpen: () => false },
    ...mocks,
  });
  const render = fn => {
    index = 0;
    const result = fn();
    effects.splice(0).forEach(run => run());
    return result;
  };
  return { load, auth, branch, alerts, render, unmount: () => cleanup.forEach(fn => fn?.()) };
}
function nodes(node) {
  if (Array.isArray(node)) return node.flatMap(nodes);
  return node?.props ? [node, ...nodes(node.props.children)] : [];
}
function editor(api, fields = {}) {
  const h = harness(api);
  const events = [];
  const Editor = h.load('components/shared/ReviewEditor').default;
  const show = () => nodes(h.render(() => Editor({
    account: A, booking: visit, close: () => events.push('close'), refresh: () => events.push('refresh'),
    saved: row => events.push(row), ...fields,
  })));
  const input = () => show().find(n => n.type === 'TextInput').props;
  const submit = () => show().filter(n => n.type === 'Pressable').at(-1).props;
  const fill = () => {
    show().find(n => n.props.accessibilityLabel === '4 out of 5').props.onPress();
    input().onChangeText('Good cut');
  };
  return { ...h, input, submit, fill, events, show };
}
test('no default five star rating, and two taps create one review', async () => {
  let count = 0;
  const ui = editor({ post: () => { count++; return response(review); } });
  assert.equal(ui.submit().disabled, true);
  ui.fill();
  const send = ui.submit().onPress;
  await Promise.all([send(), send()]);
  assert.equal(count, 1);
  assert.deepEqual(ui.events, [review]);
});
test('editing a saved review preloads the fields and uses only PATCH', async () => {
  let writes = 0;
  const ui = editor({ patch: () => { writes++; return response({ ...review, comment: '' }); } },
    { booking: null, review });
  assert.equal(ui.input().value, 'Good cut');
  assert.equal(ui.submit().disabled, true);
  ui.input().onChangeText('');
  await ui.submit().onPress();
  assert.equal(writes, 1);
  assert.equal(ui.events[0].comment, '');
});
test('expired edit is refused at send time', async () => {
  let writes = 0;
  const ui = editor({ patch: () => { writes++; } }, { booking: null, review: { ...review, editableUntil: iso(-1) } });
  ui.input().onChangeText('update');
  await ui.submit().onPress();
  assert.equal(writes, 0);
  assert.deepEqual(ui.events, ['close', 'refresh']);
});
test('lost response keeps the text and offers refresh without a second POST', async () => {
  let count = 0;
  const ui = editor({ post: () => { count++; throw new Error('network'); } });
  ui.fill();
  await ui.submit().onPress();
  assert.equal(ui.input().value, 'Good cut');
  assert.equal(ui.alerts.length, 0);
  ui.submit().onPress();
  assert.deepEqual(ui.events, ['close', 'refresh']);
  assert.equal(count, 1);
});
for (const code of ['ALREADY_REVIEWED', 'REVIEW_WINDOW_CLOSED', 'EDIT_WINDOW_CLOSED', 'REVIEW_NOT_FOUND']) {
  test(code + ' refreshes the server copy without success', async () => {
    const fail = () => { throw { response: { status: 422, data: { error: { code, message: 'Server message' } } } }; };
    const edit = code === 'EDIT_WINDOW_CLOSED' || code === 'REVIEW_NOT_FOUND';
    const ui = editor({ post: fail, patch: fail }, edit ? { booking: null, review } : {});
    ui.fill();
    ui.input().onChangeText('revised');
    await ui.submit().onPress();
    assert.deepEqual(ui.events, ['close', 'refresh']);
    assert.equal(toastOf(ui.load), 'Server message');
  });
}
test('switching owner of the session before submit sends nothing', async () => {
  let calls = 0;
  const ui = editor({ post: () => { calls++; } });
  ui.fill();
  ui.auth.user.id = B;
  await ui.submit().onPress();
  assert.equal(calls, 0);
});
test('late writes after logout, unmount or account switch have no effects', async () => {
  for (const leave of [ui => ui.unmount(), ui => { ui.auth.token = null; }, ui => { ui.auth.user.id = B; }]) {
    let resolve;
    const ui = editor({ post: () => new Promise(done => { resolve = done; }) });
    ui.fill();
    const pending = ui.submit().onPress();
    leave(ui);
    resolve(response(review));
    await pending;
    assert.deepEqual(ui.events, []);
    assert.deepEqual(ui.alerts, []);
  }
});
test('late owner page cannot replace another salon and page resets on switching', async () => {
  const replies = [];
  const h = harness({ get: (_, config) => new Promise(resolve => replies.push({ resolve, params: config.params })) });
  const hook = h.load('hooks/useReviewPage').default;
  const run = () => h.render(() => hook('owner', h.branch.selectedId));
  run().change(2);
  run();
  h.branch.selectedId = B;
  assert.equal(run().page, 1);
  assert.equal(replies[2].params.branchId, B);
  replies[2].resolve(response({ ...page, reviews: [{ ...review, branchId: B, comment: 'salon B' }] }));
  await tick();
  replies[1].resolve(response({ ...page, page: 2, reviews: [{ ...review, branchId: A }] }));
  replies[0].resolve(response({ ...page, reviews: [{ ...review, branchId: A }] }));
  await tick();
  assert.equal(run().reviews[0].comment, 'salon B');
});
test('switching accounts hides the previous customer list immediately', async () => {
  const h = harness({ get: () => response(page) });
  const hook = h.load('hooks/useReviewPage').default;
  const run = () => h.render(() => hook('mine'));
  run();
  await tick();
  assert.equal(run().reviews.length, 1);
  h.auth.user.id = B;
  assert.deepEqual(run().reviews, []);
});
// Mount nested tabs and tickets so tests exercise the same expansion and refresh paths as the screen.
const ui = require('./support/ui.cjs');
function bookingHarness(mocks) {
  const { react, mount } = ui.hookRuntime();
  const h = harness({}, {
    '@react-navigation/native': { useFocusEffect: fn => react.useEffect(fn, [fn]), useNavigation: () => ({}) },
    ...ui.base, react, zustand: ui.zustand, 'hooks/useMotionEnabled': () => false,
    'react-native': { ...ui.native, Animated: { View: 'View', Value: class { setValue() {} stopAnimation() {} } } },
    'screens/Customer/Bookings/CancelBooking': { __esModule: true, default: 'CancelBooking', RefundNote: 'RefundNote' },
    'components/shared/ReviewList': { ReviewPager: 'Pager' }, ...mocks,
  });
  const screen = ui.deepView(h.load('screens/Customer/Bookings/BookingScreen').default, {}, mount);
  return { ...h, run: () => nodes(screen.render()) };
}

test('Past shows the saved review on reopen, keeps chat and lets customers reach older visits', async () => {
  const reads = [];
  const h = bookingHarness({ 'services/bookingService': {
    getUpcomingBookings: async () => ({ bookings: [] }),
    getPastBookings: async (_, p) => {
      reads.push(p);
      return { bookings: [p === 1 ? { ...visit, review, canEditReview: true, canReview: false } : visit], totalPages: 2 };
    },
  } });
  const { run } = h;
  const button = label => run().find(n => n.props.onPress && ui.text(n) === label);
  button('Past').props.onPress();
  run();
  await tick();
  assert.ok(button('View Chat'));
  assert.ok(button('Edit review'));
  assert.equal(button('Write review'), undefined);
  run().find(n => n.props.pages === 2).props.change(2);
  run();
  await tick();
  assert.deepEqual(reads, [1, 2]);
  assert.ok(button('Write review'));
});

test('a token refresh keeps the open booking cards, and later reads use the new token', async () => {
  const tokens = [];
  const upcoming = { ...visit, status: 'CONFIRMED' };
  const h = bookingHarness({ 'services/bookingService': {
    getUpcomingBookings: async token => { tokens.push(token); return { bookings: [upcoming] }; },
  } });
  const { run } = h;
  const card = () => run().find(n => n.props.onChanged);
  run();
  await tick();
  run().find(n => n.props.onPress && ui.text(n) === 'View appointment').props.onPress();
  assert.ok(card());
  h.auth.token = 'refreshed';
  run();
  assert.ok(card(), 'an open cancel panel is not closed by a spinner');
  card().props.onChanged();
  await tick();
  assert.deepEqual(tokens, ['token', 'refreshed']);
});

test('a refreshed booking changed elsewhere cannot be overwritten by an open editor', async () => {
  let count = 0;
  const ui = editor({ post: () => { count++; } }, { booking: { ...visit, changed: true } });
  ui.fill();
  await ui.submit().onPress();
  assert.equal(count, 0);
  assert.equal(ui.input().value, 'Good cut');
  ui.submit().onPress();
  assert.deepEqual(ui.events, ['close', 'refresh']);
});
test('owner screen uses all-page statistics and does not offer unsupported replies', async () => {
  const h = harness({ get: () => response({ ...page, reviews: [{ ...review, branchId: A }] }) },
    { 'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' } });
  h.branch.salons = [{ _id: A, name: 'Test salon' }];
  const Owner = h.load('screens/Owner/Hub/OwnerReviewsScreen').default;
  const run = () => h.render(() => Owner({ navigation: {} }));
  run();
  await tick();
  const root = run();
  assert.equal(root.props.reviews.length, 1);
  assert.equal(root.props.stats.totalRatings, 13);
  assert.equal(root.props.stats.averageRating, 4.38);
  assert.equal(root.props.onReply, undefined);
});
test('an empty list after a deleted last page returns the reader to page one', async () => {
  const h = harness({ get: (_, {params}) => response({ ...page, page: params.page, totalPages: 0, reviews: [] }) });
  const hook = h.load('hooks/useReviewPage').default;
  const run = () => h.render(() => hook('mine'));
  run().change(2);
  run();
  await tick();
  assert.equal(run().page, 1);
  await tick();
  assert.deepEqual(run().reviews, []);
});
test('rows on no page or beyond the last page are refused for every list, an empty list is not', async () => {
  for (const kind of ['mine', 'salon', 'barber', 'owner']) {
    const list = async (p, totalPages, reviews) => services({ get: () => response({ salonId: A, page: p, totalPages, stats, reviews }) }).default.list(kind, A, 't', p);
    const row = { ...review, branchId: A };
    for (const [p, total] of [[1, 0], [2, 1], [3, 2]]) await assert.rejects(list(p, total, [row]), /Could not verify/, kind + ' ' + p + ' of ' + total);
    assert.equal((await list(2, 2, [row])).reviews.length, 1);
    // The last page may have emptied since it was counted. The screen then steps back.
    for (const [p, total] of [[1, 0], [2, 1]]) assert.deepEqual((await list(p, total, [])).reviews, []);
  }
});
test('customer, salon and barber lists do not need the owner role, the owner list does', async () => {
  for (const [kind, roles, rows] of [['mine', ['CUSTOMER'], 1], ['salon', ['CUSTOMER'], 1], ['barber', ['BARBER'], 1], ['owner', ['CUSTOMER'], 0], ['owner', undefined, 0]]) {
    let calls = 0;
    const h = harness({ get: () => { calls++; return response({ ...page, salonId: A, reviews: [{ ...review, branchId: A }] }); } });
    h.auth.user.roles = roles;
    const hook = h.load('hooks/useReviewPage').default;
    const run = () => h.render(() => hook(kind, A));
    run();
    await tick();
    const { reviews, loading } = run();
    assert.deepEqual([reviews.length, calls, loading], [rows, rows, false], kind + ' as ' + roles);
  }
});
