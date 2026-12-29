// P4-43: REVIEW_REQUESTED opens the requested visit and the existing review editor behind m7Notices. The real route
// rules, push handler, notification store, inbox, Bookings screen, cancel panel, editor and services run together.
// Only the HTTP client, the session, the clock and React Navigation are replaced.
const test = require('node:test');
const assert = require('node:assert/strict');
const { StackRouter, TabRouter } = require('@react-navigation/core');
const ui = require('./support/ui.cjs');
const fixtures = require('./support/m7Fixtures.cjs');
const { toastOf } = require('./support/ui.cjs');

const { loader, deferred, pressText, nodes, text, all, icon, labelled, native, hookRuntime, session, zustand, base, tick,
  deepView, landing } = ui;
const { ids, ok, errors, request, otherRequest, points, completedGeneric, unknownType,
  bookingDetail, reviewCases, pastBookings, olderVisits, unreadCount, REQUESTED_AT } = fixtures;
const copy = value => structuredClone(value);
const CUSTOMER = { _id: ids.customer, roles: ['CUSTOMER'] };
const withRoles = (...roles) => ({ ...CUSTOMER, roles });
const BOOKINGS = 'Customer/CustomerTabs/Bookings';
const MINUTE = 60000;
// The fixtures have fixed dates, so the app's clock stands five minutes after the request.
let clock;
Date.now = () => clock;
test.beforeEach(() => { clock = Date.parse(REQUESTED_AT) + 5 * MINUTE; });

const detailUrl = id => '/api/bookings/' + id;
const failure = body => ({ isAxiosError: true, response: { status: body.status, data: body.body } });
const offline = { isAxiosError: true, message: 'Network Error' };
const legacy = pages => ({ detail: reviewCases.legacy, past: page => pastBookings(pages[page - 1] ?? [], { page, totalPages: pages.length }) });
const savedReview = body => ({ _id: ids.review, bookingId: ids.booking, rating: 5, comment: '', createdAt: REQUESTED_AT,
  updatedAt: REQUESTED_AT, editableUntil: '2026-12-23T12:00:00.000Z', canEdit: true, ...body });

function app({ flag = true, user = CUSTOMER, home = 'Customer', signedIn = true, last = null, reply = {}, mocks = {} } = {}) {
  const guest = { token: null, isAuthenticated: false, isInitializing: false, user: null };
  const member = { token: 'tokA', isAuthenticated: true, isInitializing: false, user };
  const { store, sign } = session(signedIn ? member : { ...guest, isInitializing: true });
  const { react, mount } = hookRuntime();
  const calls = [], moves = [], events = {}, alerts = [], socket = {};
  const nav = { ready: signedIn };
  const answers = { rows: [request.row], unread: 1, detail: reviewCases.actionable, past: pastBookings([]), upcoming: ok({ bookings: [] }),
    write: call => ok(savedReview(call.body)), ...reply };
  // A reply can be a value, an Error-like object or a function; 'hold' waits for the test.
  const send = (method, url, body, config, answer) => {
    const call = { method, url, body, page: config?.params?.page, token: config?.headers?.Authorization, ...deferred() };
    call.answer = value => (value?.isAxiosError ? call.reject(value) : value?.status ? call.reject(failure(value)) : call.resolve({ data: copy(value) }));
    calls.push(call);
    const value = typeof answer === 'function' ? answer(call.page ?? call, call) : answer;
    if (value !== 'hold') call.answer(value);
    return call.promise;
  };
  const read = url => (/^\/api\/bookings\/past$/.test(url) ? answers.past : /^\/api\/bookings\/upcoming$/.test(url) ? answers.upcoming
    : /unread-count$/.test(url) ? unreadCount(answers.unread) : /^\/api\/notifications/.test(url)
      ? ok({ notifications: answers.rows, pagination: { page: 1, limit: 20, total: answers.rows.length, totalPages: 1 } })
      : /cancellation-eligibility$/.test(url) ? answers.eligibility : /calculate-refund$/.test(url) ? answers.refund : answers.detail);
  const api = {
    get: (url, config) => send('GET', url, undefined, config, read(url)),
    post: (url, body, config) => send('POST', url, body, config, answers.write),
    patch: (url, body, config) => send('PATCH', url, body, config, /^\/api\/reviews/.test(url) ? answers.write
      : /cancel$/.test(url) ? 'hold' : () => ok({ ...answers.rows.find(row => url.includes(row._id)), isRead: true, readAt: REQUESTED_AT })),
  };
  const screen = () => {
    const listeners = { focus: new Set(), blur: new Set() };
    const props = { route: { params: undefined }, navigation: {
      focused: false, isFocused: () => props.navigation.focused, goBack() {}, navigate: (...args) => moves.push(args), getParent: () => null,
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
  const bookingsProps = screen(), inboxProps = screen();
  const ref = {
    isReady: () => nav.ready,
    getRootState: () => ({ index: 0, routeNames: ['Customer', 'Barber', 'Owner'],
      routes: [{ name: home, state: { routeNames: ['OwnerTabs', 'Notifications'] } }] }),
    addListener: (name, fn) => { events[name] = fn; return () => {}; },
    navigate: (...args) => { moves.push(args); },
  };
  const cache = { value: last };
  const load = loader({ ...base, react, zustand,
    'hooks/useMotionEnabled': () => false,
    'react-native': { ...native, Animated: { View: 'View', Value: class { setValue() {} stopAnimation() {} } }, Alert: { alert: (...args) => alerts.push(args) } },
    'expo-notifications': { getLastNotificationResponse: () => cache.value, clearLastNotificationResponse: () => { cache.value = null; } },
    '@react-navigation/native': {
      useNavigation: () => bookingsProps.navigation,
      // Same rules as the library: once per focus, and again when the callback changes while focused.
      useFocusEffect: effect => react.useEffect(() => {
        let ran = false, stop;
        const run = () => { if (!ran) { stop = effect(); ran = true; } };
        const { navigation } = bookingsProps;
        if (navigation.isFocused()) run();
        const offFocus = navigation.addListener('focus', run);
        const offBlur = navigation.addListener('blur', () => { stop?.(); stop = undefined; ran = false; });
        return () => { stop?.(); offFocus(); offBlur(); };
      }, [effect]),
    },
    'utils/featureFlags': { supports: name => flag && name === 'm7Notices' },
    'navigation/navigationRef': { __esModule: true, default: ref },
    'services/api': { __esModule: true, default: api },
    'services/barberSocket': { getBarberSocket: () => ({ on: (name, fn) => { socket[name] = fn; }, off: name => { delete socket[name]; } }) },
    'services/pushNotificationService': { __esModule: true, default: {
      addNotificationResponseListener: fn => { events.tap = fn; }, addNotificationReceivedListener: fn => { events.foreground = fn; } } },
    'store/useAuthStore': { __esModule: true, default: store },
    'store/useOwnerSalonStore': { __esModule: true, default: Object.assign(() => ({}), { getState: () => ({}) }), activeSalonId: () => null },
    'services/ownerStaffService': { __esModule: true, default: {} },
    'services/apiRequest': { request: () => new Promise(() => {}) },
    'services/appointmentActions': { proposalOf: () => null, paymentOpen: () => false, customerAction() {}, actionError: String },
    'screens/Customer/Explore/QueueStatus': { QueueCard: 'QueueCard' },
    'utils/rebook': { openRebook() {} },
    ...mocks,
  });
  const notices = load('store/useNotificationStore').default;
  mount(() => load('hooks/usePushNotificationHandler').default(), {}).render();
  const views = {};
  const draw = async name => {
    views[name] ??= deepView(load(name === 'inbox' ? 'screens/shared/notifications/NotificationsScreen'
      : 'screens/Customer/Bookings/BookingScreen').default, name === 'inbox' ? inboxProps : bookingsProps, mount);
    let tree;
    for (let i = 0; i < 8; i++) { tree = views[name].render(); await tick(); }
    return tree;
  };
  const h = {
    alerts, calls, moves, nav, sign, answers, notices, events, socket, load, mount,
    answer: title => alerts.at(-1)[2].find(button => button.text === title).onPress?.(),
    route: (data, roles = user.roles, options) => load('utils/noticeRoute').routeOrInbox(data, roles, ids.customer, options),
    restore: () => { sign(member); nav.ready = true; events.ready(); },
    guest: () => sign(guest),
    tap: (push, identifier = 'x') => events.tap({ notification: { request: { identifier, content: { data: copy(push) } } } }),
    held: url => calls.filter(call => call.url === url).at(-1),
    details: (id = ids.booking) => calls.filter(call => call.url === detailUrl(id)).length,
    pages: () => calls.filter(call => call.url === '/api/bookings/past').map(call => call.page),
    writes: () => calls.filter(call => /^\/api\/reviews/.test(call.url)),
    reads: () => calls.filter(call => call.method === 'PATCH' && /notifications/.test(call.url)).map(call => call.url.match(/[a-f\d]{24}/)[0]),
    bookings: () => { inboxProps.navigation.set(false); bookingsProps.navigation.set(true); return draw('bookings'); },
    // Carries the last navigate() to the Bookings tab.
    arrive: (move = moves.at(-1)) => {
      const { path, params } = landing(move);
      assert.equal(path, BOOKINGS);
      bookingsProps.route = { params };
      return h.bookings();
    },
    leave: () => bookingsProps.navigation.set(false),
    remount: () => { views.bookings.unmount(); delete views.bookings; },
    params: () => bookingsProps.route.params,
    open: async (push = request.push, key) => { h.tap(push, key); return h.arrive(); },
    inbox: () => { bookingsProps.navigation.set(false); inboxProps.navigation.set(true); return draw('inbox'); },
    tapRow: async event => {
      const list = all(await h.inbox(), 'FlatList')[0];
      list.props.renderItem({ item: list.props.data.find(row => row._id === event.row._id) }).props.onPress();
      return draw('inbox');
    },
    press: async label => { const tree = await h.bookings(); (pressText(tree, label) ?? labelled(tree, label)).props.onPress(); return h.bookings(); },
    fill: async (stars, comment) => {
      labelled(await h.bookings(), new RegExp(`^${stars} out of 5$`)).props.onPress();
      if (comment !== undefined) all(await h.bookings(), 'TextInput')[0].props.onChangeText(comment);
      return h.bookings();
    },
  };
  return h;
}

const editor = tree => {
  const titles = nodes(tree).filter(n => n.type === 'Text' && ['Rate your visit', 'Edit review'].includes(text(n)) && !pressTextOf(tree, n));
  assert.ok(titles.length < 2, 'never two editors');
  return titles.length ? text(titles[0]) : null;
};
// 'Edit review' is also the button on the card.
const pressTextOf = (tree, node) => nodes(tree).some(n => n.props?.onPress && nodes(n.props.children).includes(node));
const draft = tree => all(tree, 'TextInput')[0].props.value;
const stars = tree => nodes(tree).filter(n => n.props?.accessibilityRole === 'radio' && n.props.accessibilityState.checked).length;
const cards = tree => nodes(tree).filter(n => n.type === 'View' && /^[a-f\d]{24}$/.test(n.props.key ?? '')).map(n => n.props.key);
const highlighted = tree => nodes(tree).filter(n => n.type === 'View' && [n.props.style].flat(3).some(s => s?.borderWidth === 2)).map(n => n.props.key);
const opened = moves => moves.filter(move => landing(move).path === BOOKINGS);
const inboxOf = root => [root, { screen: 'Notifications', initial: false }];
const change = (event, row, data) => ({ ...event.row, ...row, data: { ...event.row.data, ...data } });
const detailWith = patch => ok({ ...reviewCases.actionable.data, ...patch });

// ---------- A. contract and routes ----------
test('a review request row, socket row and push all name the same visit in Past bookings', () => {
  const h = app();
  for (const event of [request, otherRequest]) {
    for (const data of [event.row, event.socket.data, event.push, { ...event.row, isRead: true }]) {
      const { path, params } = landing(h.route(data));
      assert.equal(path, BOOKINGS);
      assert.deepEqual([params.focusBookingId, params.tab, params.openReview], [event.row.bookingId, 'past', true]);
      assert.deepEqual(params.reviewNotice, { type: 'REVIEW_REQUESTED', account: ids.customer, bookingId: event.row.bookingId,
        branchId: event.row.data.branchId, notificationId: event.row._id, sentAt: event.row.sentAt });
    }
  }
});

test('a malformed review request for this account stays in its own inbox', () => {
  const h = app();
  const bad = {
    'bad booking': change(request, { bookingId: 'x' }, { bookingId: 'x' }), 'no booking': change(request, { bookingId: undefined }),
    'other nested booking': change(request, {}, { bookingId: ids.otherBooking }),
    'no branch': change(request, {}, { branchId: undefined }), 'bad branch': change(request, {}, { branchId: 'x' }),
    'other top-level branch': change(request, { branchId: ids.otherBranch }), 'branch outside data': change(request, { branchId: ids.branch }, { branchId: undefined }),
    'other nested type': change(request, {}, { type: 'LOYALTY_EARNED' }), 'other nested notice': change(request, {}, { notificationId: points.row._id }),
    'bad notice id': change(request, { _id: 'x' }), 'no role': change(request, {}, { recipientRole: undefined }),
    'role outside data': { ...change(request, {}, { recipientRole: undefined }), recipientRole: 'CUSTOMER' },
    'no account': change(request, { userId: undefined }),
    'account named as in a push': { ...request.row, userId: undefined, recipientId: ids.customer },
    'push without a notice id': { ...request.push, notificationId: undefined }, 'push without a role': { ...request.push, recipientRole: undefined },
    'push without a booking': { ...request.push, bookingId: undefined }, 'push without a branch': { ...request.push, branchId: undefined },
    'push with a bad branch': { ...request.push, branchId: 'x' }, 'push with another nested branch': { ...request.push, data: { branchId: ids.otherBranch } },
    'push with the branch only in data': { ...request.push, branchId: undefined, data: { branchId: ids.branch } },
  };
  for (const sentAt of [undefined, null, '', 'yesterday', '1', '2026-12-22', '2026-13-45T12:00:00.000Z', 1766404800000]) {
    bad[`row sent at ${sentAt}`] = { ...request.row, sentAt };
    bad[`push sent at ${sentAt}`] = { ...request.push, sentAt };
  }
  for (const [name, data] of Object.entries(bad)) assert.deepEqual(h.route(data), inboxOf('Customer'), name);
});

test('another recipient, a contradictory role and a role not held open nothing', () => {
  const h = app({ user: withRoles('CUSTOMER', 'BARBER') });
  for (const data of [{ ...request.push, recipientId: ids.otherAccount }, change(request, { userId: ids.otherAccount }),
    change(request, {}, { recipientId: ids.otherAccount }), { ...request.push, data: { recipientRole: 'BARBER' } },
    { ...request.row, recipientRole: 'BARBER' }, { ...request.push, recipientRole: 'SALON_OWNER' }]) assert.equal(h.route(data), null);
  assert.deepEqual(h.route({ ...request.push, recipientRole: 'BARBER' }), inboxOf('Barber'));
  assert.equal(h.route(request.push, ['BARBER']), null);
});

test('review, loyalty, appointment, owner and barber notices never share a destination', () => {
  const h = app();
  const { opensRewards, opensReview } = h.load('utils/noticeRoute');
  const kind = (data, roles) => { const route = h.route(data, roles); return [landing(route).path, opensRewards(route), opensReview(route)]; };
  assert.deepEqual(kind(request.push), [BOOKINGS, false, true]);
  assert.deepEqual(kind(points.push), ['Customer/CustomerTabs/Profile/CustomerProfile', true, false]);
  const plain = [[completedGeneric.push, undefined, 'Customer/Notifications'], [unknownType.push, undefined, 'Customer/Notifications'],
    [{ ...completedGeneric.push, type: 'SUBSTITUTE_NEEDED', recipientRole: 'SALON_OWNER', branchId: ids.branch }, ['SALON_OWNER'], 'Owner/Notifications'],
    [{ ...completedGeneric.push, type: 'BOOKING_REQUEST', recipientRole: 'BARBER' }, ['BARBER'], 'Barber/BookingRequestDetails']];
  for (const [data, roles, path] of plain) assert.deepEqual(kind(data, roles), [path, false, false]);
  assert.equal(h.route({ ...completedGeneric.push, type: 'SUBSTITUTE_NEEDED', recipientRole: 'SALON_OWNER', branchId: ids.branch },
    ['SALON_OWNER'])[1].params.ownerBooking.branchId, ids.branch);
  assert.ok(landing(h.route(completedGeneric.push)).params.appointment);
  // The tab alone is neither: the action has to be named, and in its own tab.
  for (const params of [undefined, { screen: 'Bookings' }, { screen: 'Bookings', params: { openRewards: true } },
    { screen: 'Profile', params: { openReview: true } }, { screen: 'Profile', params: { screen: 'CustomerProfile' } }]) {
    const route = ['Customer', { screen: 'CustomerTabs', pop: true, params }];
    assert.deepEqual([opensRewards(route), opensReview(route)], [false, false]);
  }
  assert.equal(opensRewards(null) || opensReview(undefined), false);
});

test('the route really leads from the inbox to the existing Bookings tab', () => {
  const h = app();
  const [, target] = h.route(request.row);
  const router = StackRouter({ initialRouteName: 'CustomerTabs' });
  const options = { routeNames: ['CustomerTabs', 'Notifications'], routeParamList: {}, routeGetIdList: {} };
  let state = router.getInitialState(options);
  state = router.getStateForAction(state, { type: 'NAVIGATE', payload: { name: 'Notifications' } }, options);
  state = router.getStateForAction(state, { type: 'NAVIGATE', payload: { name: target.screen, params: target.params, pop: target.pop } }, options);
  assert.deepEqual(state.routes.map(route => route.name), ['CustomerTabs']);
  const tabs = TabRouter({}), tabOptions = { routeNames: ['Explore', 'Bookings', 'Inbox', 'Profile'], routeParamList: {}, routeGetIdList: {} };
  const before = tabs.getInitialState(tabOptions);
  const after = tabs.getStateForAction(before, { type: 'NAVIGATE', payload: { name: target.params.screen, params: target.params.params } }, tabOptions);
  assert.equal(after.routes[after.index].name, 'Bookings');
  assert.deepEqual(after.routes.map(route => route.key), before.routes.map(route => route.key), 'the other tabs stay as they are');
  assert.equal(after.routes[after.index].params.focusBookingId, ids.booking);
});

// ---------- B. opening ----------
test('an inbox tap opens the editor for the requested visit, and sending it shows the saved review there', async () => {
  const other = bookingDetail({ bookingId: ids.otherBooking });
  const h = app({ reply: { rows: [completedGeneric.row, request.row, points.row], past: pastBookings([other, reviewCases.actionable]) } });
  const list = await h.inbox();
  const item = all(list, 'FlatList')[0].props.renderItem({ item: request.row });
  assert.equal(icon(item, 'star-outline').length, 1);
  assert.match(text(item), /How was your visit\?/);
  await h.tapRow(request);
  assert.deepEqual(h.reads(), [], 'nothing is marked before the visit opens');
  let tree = await h.arrive();
  assert.equal(editor(tree), 'Rate your visit');
  assert.equal(stars(tree), 0, 'no rating is chosen for the customer');
  assert.deepEqual(highlighted(tree), [ids.booking]);
  assert.deepEqual(cards(tree), [ids.booking, ids.otherBooking], 'the requested visit comes first, and only once');
  assert.ok(Object.values(h.params()).every(value => value === undefined));
  assert.equal(h.writes().length, 0, 'opening writes nothing');
  assert.deepEqual([h.details(), h.pages()], [1, [1]], 'one check and the usual list');
  assert.deepEqual(h.reads(), [request.row._id], 'the loyalty notice for the same visit stays unread');

  await h.fill(5, 'Great fade');
  const saved = savedReview({ comment: 'Great fade' });
  h.answers.detail = detailWith({ review: saved, canReview: false, canEditReview: true });
  tree = await h.press('Submit review');
  assert.deepEqual(h.writes().map(call => [call.method, call.url, call.body]),
    [['POST', '/api/reviews', { bookingId: ids.booking, rating: 5, comment: 'Great fade' }]]);
  assert.equal(editor(tree), null);
  assert.deepEqual(highlighted(tree), [ids.booking]);
  assert.match(text(tree), /Your rating · 5 ?\/5 Great fade Edit review/);
  assert.match(text(tree), /You already reviewed this visit\. You can still change your review\./);
  assert.equal(toastOf(h.load), 'Thanks for your review!');
});

test('a cold-start tap waits for the session and navigation, and is delivered once', async () => {
  const response = { notification: { request: { identifier: 'x', content: { data: copy(request.push) } } } };
  const h = app({ signedIn: false, last: response });
  assert.equal(h.moves.length, 0);
  h.sign({ token: 'tokA', isAuthenticated: true, isInitializing: false, user: CUSTOMER });
  assert.equal(h.moves.length, 0, 'the session is ready before the navigator');
  h.nav.ready = true;
  h.events.ready();
  h.events.state();
  h.events.tap(response);
  assert.equal(opened(h.moves).length, 1);
  assert.equal(editor(await h.arrive()), 'Rate your visit');
  assert.equal(h.details(), 1);
});

test('receiving a request never navigates, reads or opens anything, and duplicates open once', async () => {
  const h = app();
  await h.bookings();
  h.events.foreground({ request: { content: { data: copy(request.push) } } });
  h.notices.getState().addNotification(copy(request.socket.data));
  h.notices.getState().addNotification(copy(request.socket.data));
  h.socket.new_notification(copy(request.socket));
  assert.equal(editor(await h.bookings()), null);
  assert.deepEqual([h.moves.length, h.reads().length, h.details()], [0, 0, 0]);
  assert.equal(h.notices.getState().notifications.filter(row => row._id === request.row._id).length, 1);
  h.tap(request.push, 'one');
  h.tap(request.push, 'two');
  assert.equal(opened(h.moves).length, 1);
  assert.equal(editor(await h.arrive()), 'Rate your visit');
});

test('a request opens from Upcoming or a later Past page, and again only when it is tapped again', async () => {
  const pages = [[...olderVisits(1)], [bookingDetail({ bookingId: ids.otherBooking })]];
  const h = app({ reply: { past: page => pastBookings(pages[page - 1], { page, totalPages: 2 }) } });
  await h.bookings();
  assert.equal(editor(await h.open()), 'Rate your visit', 'from Upcoming');
  await h.press(/^Close review$/);
  // Going away and back shows the normal list, with nothing left over from the notice.
  h.leave();
  let tree = await h.bookings();
  assert.deepEqual([editor(tree), highlighted(tree).length], [null, 0]);
  const stale = h.moves.at(-1);
  h.remount();
  tree = await h.arrive(stale);
  assert.deepEqual([editor(tree), highlighted(tree).length, h.details()], [null, 0, 1], 'an old target does nothing after a remount');

  await h.press('Past');
  tree = await h.press('Next');
  assert.deepEqual(cards(tree), [ids.otherBooking]);
  await h.tapRow(request);
  tree = await h.arrive();
  assert.equal(editor(tree), 'Rate your visit', 'an intentional second tap');
  assert.equal(cards(tree)[0], ids.booking);
  assert.equal(h.details(), 2);
});

// ---------- C. eligibility ----------
const READ = [request.row._id];
const outcomes = [
  ['actionable', reviewCases.actionable, 'Rate your visit', /This is the visit you were asked to review\./, READ],
  ['editable', reviewCases.editable, null, /You already reviewed this visit\. You can still change your review\..*Your rating · 4 ?\/5 Good cut Edit review/, READ],
  ['locked', reviewCases.locked, null, /You already reviewed this visit\. It can no longer be changed\..*Your rating · 4 ?\/5 Good cut/, READ],
  ['expired', reviewCases.expired, null, /Reviews close 14 days after a visit/, READ],
  ['refused', detailWith({ canReview: false }), null, /This visit cannot be reviewed\./, READ],
  ['cancelled', reviewCases.cancelled, null, /This visit was not completed/, READ],
  ['pending', reviewCases.pending, null, /This visit was not completed/, READ],
  ['missing', reviewCases.missing, null, /This visit is no longer available/, READ],
  ['wrong branch', reviewCases.wrongBranch, null, /This visit is no longer available/, []],
  ['wrong account', reviewCases.wrongAccount, null, /This visit is no longer available/, []],
  ['no branch', detailWith({ branchId: null }), null, /This visit is no longer available/, []],
  ['another booking', detailWith({ _id: ids.otherBooking }), null, /This visit is no longer available/, []],
  ['access refused', { status: 403, body: { success: false, message: 'Role denied: X1' } }, null, /This visit is no longer available/, []],
  ['only canReview', ok({ ...reviewCases.legacy.data, canReview: true }), null, /could not check/, []],
  ['no completion time', detailWith({ completedAt: null }), null, /could not check/, []],
  ['text permission', detailWith({ canReview: 'true' }), null, /could not check/, []],
  ['no status', detailWith({ statusId: null }), null, /could not check/, []],
  ['two statuses', detailWith({ status: 'CANCELLED' }), null, /could not check/, []],
  ['create and edit', detailWith({ canEditReview: true }), null, /could not check/, []],
  ['create with a review', ok({ ...reviewCases.editable.data, canReview: true }), null, /could not check/, []],
  ['create after the window', ok({ ...reviewCases.expired.data, canReview: true }), null, /could not check/, []],
  ['review of another booking', ok({ ...reviewCases.editable.data, review: { ...reviewCases.editable.data.review, bookingId: ids.otherBooking } }), null, /could not check/, []],
  ['two edit answers', ok({ ...reviewCases.locked.data, canEditReview: true }), null, /could not check/, []],
];
test('only a visit the server opens for review starts an editor, and each other answer is explained', async () => {
  for (const [name, detail, title, message, reads] of outcomes) {
    // The past list would allow a review, but it may not overrule the answer for this visit.
    const h = app({ reply: { detail, past: pastBookings([bookingDetail({ bookingId: ids.otherBooking }), reviewCases.actionable]) } });
    const tree = await h.open();
    assert.equal(editor(tree), title, name);
    assert.match(text(tree), message, name);
    assert.doesNotMatch(text(tree), /Role denied|BOOKING_NOT_FOUND|undefined|null/, name);
    assert.deepEqual(h.reads(), reads, name);
    assert.deepEqual(h.pages(), [1], name + ': an explicit answer needs no search');
    assert.equal(h.writes().length, 0, name);
    const shown = !/no longer available/.test(message.source);
    assert.deepEqual(highlighted(tree), shown ? [ids.booking] : [], name);
    // An unverified visit offers a new check, never a way to write.
    const unsure = /could not check/.test(message.source);
    assert.equal(!!pressText(tree, 'Try again'), unsure, name);
    if (unsure) assert.doesNotMatch(text(nodes(tree).find(n => n.props?.key === ids.booking)), /Write review|Edit review/, name);
  }
});

test('an editable review opens only from its button, and is changed with PATCH', async () => {
  const h = app({ reply: { detail: reviewCases.editable } });
  assert.equal(editor(await h.open()), null);
  const tree = await h.press('Edit review');
  assert.deepEqual([editor(tree), stars(tree), draft(tree)], ['Edit review', 1, 'Good cut']);
  await h.fill(3, 'Fine');
  h.answers.detail = detailWith({ review: savedReview({ rating: 3, comment: 'Fine' }), canReview: false, canEditReview: true });
  assert.match(text(await h.press('Save changes')), /Your rating · 3 ?\/5 Fine/);
  assert.deepEqual(h.writes().map(call => [call.method, call.url, call.body]),
    [['PATCH', '/api/reviews/' + ids.review, { rating: 3, comment: 'Fine' }]]);
});

// ---------- D. today's backend ----------
test('without the new fields the visit is found on at most three past pages, and no page is read twice', async () => {
  const wanted = reviewCases.actionable;
  const found = [[[wanted]], [olderVisits(1), [wanted]], [olderVisits(1), olderVisits(2), [wanted]], [olderVisits(1), [wanted], olderVisits(3)]];
  for (const [i, pages] of found.entries()) {
    const h = app({ reply: legacy(pages) });
    const tree = await h.open();
    assert.equal(editor(tree), 'Rate your visit', `case ${i}`);
    assert.deepEqual(h.pages(), [1, 2, 3].slice(0, pages.findIndex(rows => rows.includes(wanted)) + 1), `case ${i}`);
    assert.equal(cards(tree).filter(key => key === ids.booking).length, 1);
    assert.match(text(tree), /Gulshan Cuts/);
    assert.deepEqual(h.reads(), READ);
    // The list on screen does not hold this visit, which says nothing about the review being written.
    await h.fill(5);
    h.socket['booking:status-changed']();
    await new Promise(resolve => setTimeout(resolve, 170));
    await h.press('Submit review');
    assert.equal(h.writes().length, 1, `case ${i}`);
  }
});

test('a visit that is not on those pages is shown without an editor and stays unread', async () => {
  const other = bookingDetail({ bookingId: ids.otherBooking });
  const cases = { 'after page three': [[olderVisits(1), olderVisits(2), olderVisits(3), [reviewCases.actionable]], [1, 2, 3]],
    'no more pages': [[olderVisits(1), [other]], [1, 2]], 'no match': [[[other]], [1]], 'no fields there either': [[[reviewCases.legacy]], [1]] };
  for (const [name, [pages, read]] of Object.entries(cases)) {
    const h = app({ reply: legacy(pages) });
    const tree = await h.open();
    assert.equal(editor(tree), null, name);
    assert.deepEqual(h.pages(), read, name);
    assert.match(text(tree), /We could not check whether this visit can be reviewed\./, name);
    assert.deepEqual(highlighted(tree), [ids.booking], name + ': the visit itself is still shown');
    assert.ok(pressText(tree, 'Try again'), name);
    assert.deepEqual(h.reads(), [], name);
  }
});

test('a found row must also be this salon and account, and its own refusal ends the search', async () => {
  const row = patch => ({ data: { ...reviewCases.actionable.data, ...patch } });
  for (const [found, message, reads] of [[reviewCases.wrongBranch, /no longer available/, []], [reviewCases.wrongAccount, /no longer available/, []],
    [row({ canReview: false }), /cannot be reviewed/, READ], [reviewCases.expired, /Reviews close 14 days/, READ],
    [reviewCases.locked, /can no longer be changed/, READ], [reviewCases.editable, /can still change your review/, READ]]) {
    const h = app({ reply: legacy([[found], [reviewCases.actionable]]) });
    const tree = await h.open();
    assert.equal(editor(tree), null);
    assert.match(text(tree), message);
    assert.deepEqual([h.pages(), h.reads()], [[1], reads]);
  }
  // A cancelled visit needs no search at all: today's reply already says so.
  const h = app({ reply: { ...legacy([[reviewCases.actionable]]), detail: ok({ ...reviewCases.legacy.data, statusId: { name: 'CANCELLED' } }) } });
  assert.equal(editor(await h.open()), null);
  assert.match(text(await h.bookings()), /This visit was not completed/);
});

test('a failed check opens nothing, stays unread and can be tried again', async () => {
  const broken = { offline, 'server error': errors.server, 'signed out': errors.unauthenticated, 'not a booking': ok(null) };
  for (const [name, detail] of Object.entries(broken)) {
    const h = app({ reply: { detail } });
    let tree = await h.open();
    assert.equal(editor(tree), null, name);
    assert.match(text(tree), /We could not open this visit\. Check your connection and try again\./, name);
    assert.deepEqual([h.reads(), h.pages()], [[], [1]], name);
    h.answers.detail = reviewCases.actionable;
    assert.equal(editor(await h.press('Try again')), 'Rate your visit', name);
    assert.deepEqual(h.reads(), READ, name);
  }
  // The search itself can fail too, then the retry reads that page again. The list error does not hide the visit.
  const h = app({ reply: { detail: reviewCases.legacy, past: offline } });
  const tree = await h.open();
  assert.match(text(tree), /could not check whether/);
  assert.deepEqual([editor(tree), highlighted(tree), h.pages(), h.reads()], [null, [ids.booking], [1], []]);
  h.answers.past = pastBookings([reviewCases.actionable]);
  assert.equal(editor(await h.press('Try again')), 'Rate your visit');
});

// Each bad reply must leave the visit unreviewable, unread and retryable; a good reply then opens it once.
async function refused(name, bad, good, message = /could not (check|open)/) {
  const h = app({ reply: bad });
  const tree = await h.open();
  assert.equal(editor(tree), null, name);
  assert.match(text(tree), message, name);
  assert.doesNotMatch(text(tree), /Checking your visit/, name);
  const card = nodes(tree).find(n => n.props?.key === ids.booking);
  assert.doesNotMatch(card ? text(card) : '', /Write review|Edit review|Your rating/, name);
  assert.deepEqual([h.reads(), h.writes().length], [[], 0], name);
  Object.assign(h.answers, good);
  assert.equal(editor(await h.press('Try again')), 'Rate your visit', name + ': retried');
  assert.deepEqual(h.reads(), READ, name);
}
const visitRow = patch => ({ data: { ...reviewCases.actionable.data, ...patch } });
const pageOf = patch => ok({ ...pastBookings([reviewCases.actionable]).data, ...patch });

test('a reply that does not confirm success never opens a review, whatever it contains', async () => {
  const { data } = reviewCases.actionable, page = pastBookings([reviewCases.actionable]);
  const good = { detail: reviewCases.actionable };
  for (const [name, detail] of Object.entries({ 'success false': { success: false, data }, 'no success': { data }, 'text success': { success: 'true', data },
    'no data': { success: true }, 'a list': ok([data]), 'text data': ok('booking'), 'empty reply': null })) {
    await refused('detail: ' + name, { detail }, good, /could not open/);
  }
  const legacyGood = legacy([[reviewCases.actionable]]);
  for (const [name, past] of Object.entries({ 'success false': { success: false, data: page.data }, 'no success': { data: page.data },
    'no data': { success: true }, 'empty reply': null })) {
    await refused('past: ' + name, { detail: reviewCases.legacy, past }, legacyGood, /could not check/);
  }
});

test('today\'s detail and the past row must each be a completed visit', async () => {
  for (const status of ['CANCELLED', 'PENDING_BARBER', 'NO_SHOW', undefined]) {
    for (const row of [visitRow({ statusId: status && { name: status } }), visitRow({ status: status ?? 7 })]) {
      await refused('past row ' + status, legacy([[row]]), legacy([[reviewCases.actionable]]), /could not check/);
    }
  }
  // The detail reply counts just as much: without a readable status there is nothing to look up.
  const h = app({ reply: { ...legacy([olderVisits(1), [reviewCases.actionable]]), detail: ok({ ...reviewCases.legacy.data, statusId: null }) } });
  assert.equal(editor(await h.open()), null);
  assert.deepEqual([h.pages(), h.reads()], [[1], []], 'only the list itself');
});

test('only null means not reviewed, and only a complete review of this visit counts as one', async () => {
  const saved = reviewCases.editable.data.review;
  const values = [false, 0, '', true, 'review', [], [saved], {}];
  const objects = [{ _id: 'x' }, { _id: undefined }, { bookingId: undefined }, { bookingId: ids.otherBooking }, { rating: 0 }, { rating: 6 },
    { rating: 4.5 }, { rating: '4' }, { comment: 7 }, { comment: {} }, { deletedAt: REQUESTED_AT }, { canEdit: undefined }, { canEdit: 'true' },
    { editableUntil: undefined }, { editableUntil: 'soon' }].map(patch => ({ ...saved, ...patch }));
  const cases = [...values.map(review => ({ review })), ...objects.map(review => ({ review, canReview: false, canEditReview: true })),
    ...values.map(review => ({ review, canReview: false, canEditReview: false }))];
  for (const [i, patch] of cases.entries()) {
    const name = i + ' ' + JSON.stringify(patch);
    await refused(name, { detail: detailWith(patch) }, { detail: reviewCases.actionable }, /could not check/);
    await refused('past ' + name, legacy([[visitRow(patch)]]), legacy([[reviewCases.actionable]]), /could not check/);
  }
  // A review without a comment is complete.
  for (const comment of [null, undefined, '']) {
    const h = app({ reply: { detail: detailWith({ review: { ...saved, comment }, canReview: false, canEditReview: true }) } });
    assert.match(text(await h.open()), /already reviewed.*Your rating · 4/);
    assert.deepEqual(h.reads(), READ);
  }
});

test('a malformed past page ends the check with a retry instead of failing or loading forever', async () => {
  const good = legacy([[reviewCases.actionable]]);
  const { data: row } = reviewCases.actionable;
  const pages = { 'bookings as an object': pageOf({ bookings: {} }), 'no bookings': pageOf({ bookings: undefined }), 'null bookings': pageOf({ bookings: null }),
    'text bookings': pageOf({ bookings: 'none' }), 'a bare list': ok([row]), 'no page count': pageOf({ totalPages: undefined }), 'text page count': pageOf({ totalPages: '1' }),
    'negative page count': pageOf({ totalPages: -1 }), 'half a page': pageOf({ totalPages: 1.5 }), 'rows beyond the last page': pageOf({ totalPages: 0 }),
    'another page': pageOf({ page: 2, totalPages: 2 }), 'only malformed rows': pageOf({ bookings: [null, 5, 'x', [], {}] }) };
  for (const [name, past] of Object.entries(pages)) await refused(name, { detail: reviewCases.legacy, past }, good, /could not check/);
  // A bad row next to the right one does no harm, and a later bad page ends the search.
  let h = app({ reply: { detail: reviewCases.legacy, past: pageOf({ bookings: [null, 5, row] }) } });
  assert.equal(editor(await h.open()), 'Rate your visit');
  h = app({ reply: { detail: reviewCases.legacy, past: page => (page === 1 ? pastBookings(olderVisits(1), { totalPages: 3 }) : pageOf({ page, bookings: {}, totalPages: 3 })) } });
  assert.match(text(await h.open()), /could not check/);
  assert.deepEqual(h.pages(), [1, 2]);
});

test('an unexpected failure inside the check still ends in a retry', async () => {
  let broken = true;
  const h = app({ mocks: { 'services/reviewRequest': { findVisit: async notice => {
    if (broken) throw new TypeError('unexpected');
    return { outcome: 'create', booking: reviewCases.actionable.data, notice };
  } } } });
  assert.match(text(await h.open()), /We could not open this visit/);
  assert.deepEqual(h.reads(), []);
  broken = false;
  assert.equal(editor(await h.press('Try again')), 'Rate your visit');
});

// ---------- E. sending ----------
test('two taps on Submit send one review', async () => {
  const h = app({ reply: { write: 'hold' } });
  await h.open();
  const submit = pressText(await h.fill(4), 'Submit review').props.onPress;
  submit();
  submit();
  await h.bookings();
  assert.equal(h.writes().length, 1);
});

test('a refused review shows the saved state again without reopening the editor', async () => {
  const saved = reviewCases.editable;
  for (const [reply, edit, next, message] of [
    [errors.alreadyReviewed, false, saved, /Your rating · 4 ?\/5 Good cut/],
    [errors.reviewWindowClosed, false, reviewCases.expired, /Reviews close 14 days after a visit/],
    [errors.editWindowClosed, true, reviewCases.locked, /It can no longer be changed\./],
    [errors.bookingNotFound, false, reviewCases.missing, /no longer available/],
    [{ status: 403, body: { success: false, message: 'Role denied: X1' } }, false, { status: 403, body: {} }, /no longer available/],
    // Refused, yet the visit still looks open: the customer decides whether to try again.
    [errors.alreadyReviewed, false, reviewCases.actionable, /asked to review/]]) {
    const h = app({ reply: { detail: edit ? saved : reviewCases.actionable, write: reply } });
    await h.open();
    if (edit) await h.press('Edit review');
    await h.fill(2, 'Changed');
    h.answers.detail = next;
    const tree = await h.press(edit ? 'Save changes' : 'Submit review');
    assert.equal(editor(tree), null);
    assert.match(text(tree), message);
    assert.ok(toastOf(h.load));
    assert.doesNotMatch(toastOf(h.load), /Role denied/);
    h.load('utils/toast').resetToasts();
    assert.equal(h.writes().length, 1);
    if (/no longer available/.test(message.source)) assert.ok(!cards(tree).includes(ids.booking), 'the refused visit is no longer shown');
  }
});

test('a lost response keeps the text, sends nothing again and then shows what was saved', async () => {
  const h = app({ reply: { write: offline } });
  await h.open();
  await h.fill(4, 'Good cut');
  let tree = await h.press('Submit review');
  assert.equal(draft(tree), 'Good cut');
  assert.match(text(tree), /could not confirm the save/);
  h.answers.detail = reviewCases.editable;
  tree = await h.press('Close and refresh');
  assert.equal(editor(tree), null);
  assert.match(text(tree), /You already reviewed this visit\..*Your rating · 4 ?\/5 Good cut/);
  assert.equal(h.writes().length, 1);
});

// ---------- F. accounts and competing requests ----------
test('logout, another account, a lost role, leaving or unmounting during the check opens nothing', async () => {
  const cases = {
    logout: h => h.guest(), 'another account': h => h.sign({ user: { ...CUSTOMER, _id: ids.otherAccount } }),
    'role removed': h => h.sign({ user: withRoles('BARBER') }), 'left the tab': h => h.leave(),
    'chose Upcoming': h => h.press('Upcoming'),
  };
  for (const [name, act] of Object.entries(cases)) {
    const h = app({ reply: { detail: 'hold' } });
    assert.match(text(await h.open()), /Checking your visit/, name);
    await act(h);
    if (name === 'another account') await h.bookings();
    h.held(detailUrl(ids.booking)).answer(reviewCases.actionable);
    const tree = await h.bookings();
    assert.deepEqual([editor(tree), highlighted(tree).length, h.reads().length], [null, 0, 0], name);
  }
  const h = app({ reply: { detail: 'hold' } });
  await h.open();
  h.remount();
  h.held(detailUrl(ids.booking)).answer(reviewCases.actionable);
  assert.equal(editor(await h.bookings()), null);
  assert.deepEqual(h.reads(), []);
});

test('a target kept from another account is cleared without a request', async () => {
  const h = app();
  h.tap(request.push);
  h.sign({ user: { ...CUSTOMER, _id: ids.otherAccount }, token: 'tokB' });
  const tree = await h.arrive();
  assert.deepEqual([editor(tree), h.details(), h.reads().length], [null, 0, 0]);
  assert.equal(h.params().reviewNotice, undefined);
  // A tap still waiting for its session is dropped with it.
  const waiting = app();
  waiting.nav.ready = false;
  waiting.tap(request.push);
  waiting.sign({ user: { ...CUSTOMER, _id: ids.otherAccount } });
  waiting.nav.ready = true;
  waiting.events.ready();
  assert.equal(waiting.moves.length, 0);
});

test('a refreshed token keeps the request, and later reads and writes use the new one', async () => {
  const h = app({ reply: { ...legacy([[reviewCases.actionable]]), detail: 'hold' } });
  await h.open();
  h.sign({ token: 'fresh' });
  await h.bookings();
  h.held(detailUrl(ids.booking)).answer(reviewCases.legacy);
  assert.equal(editor(await h.bookings()), 'Rate your visit');
  await h.fill(5);
  await h.press('Submit review');
  assert.equal(h.writes()[0].token, 'Bearer fresh');
});

test('of two quick taps only the newest opens, however late the older answer comes', async () => {
  for (const slowFirst of [true, false]) {
    const h = app({ reply: { detail: 'hold', rows: [request.row, otherRequest.row] } });
    await h.open();
    h.tap(otherRequest.push);
    await h.arrive();
    const second = bookingDetail({ bookingId: ids.otherBooking, branchId: ids.otherBranch });
    const answerA = () => h.held(detailUrl(ids.booking)).answer(reviewCases.actionable);
    const answerB = () => h.held(detailUrl(ids.otherBooking)).answer(second);
    if (slowFirst) { answerB(); await h.bookings(); answerA(); } else { answerA(); await h.bookings(); answerB(); }
    const tree = await h.bookings();
    assert.equal(editor(tree), 'Rate your visit');
    assert.deepEqual(highlighted(tree), [ids.otherBooking]);
    await h.fill(5);
    h.answers.write = call => ok(savedReview({ ...call.body }));
    await h.press('Submit review');
    assert.equal(h.writes()[0].body.bookingId, ids.otherBooking);
    assert.deepEqual(h.reads(), [otherRequest.row._id]);
  }
});

test('customers who are also barbers or owners reach the customer side, and their saved area is left alone', async () => {
  for (const [role, home] of [['BARBER', 'Barber'], ['SALON_OWNER', 'Owner']]) {
    const h = app({ user: withRoles('CUSTOMER', role), home });
    assert.equal(editor(await h.open()), 'Rate your visit');
    assert.deepEqual(h.moves.map(move => landing(move).path), [BOOKINGS], role);
    await h.tapRow(request);
    assert.equal(landing(h.moves.at(-1)).path, BOOKINGS, 'also from the inbox of the other side');
  }
});

// ---------- G. drafts and other work ----------
test('an unsaved review is replaced only after the customer agrees', async () => {
  const h = app({ reply: { rows: [request.row, otherRequest.row] } });
  await h.open();
  await h.fill(4, 'Half written');
  const before = h.moves.length;
  h.tap(otherRequest.push);
  h.events.state();
  assert.equal(h.moves.length, before);
  assert.equal(h.alerts.length, 1, 'asked once');
  assert.equal(h.alerts[0][0], 'Your review is not saved');
  h.answer('Keep editing');
  assert.equal(draft(await h.bookings()), 'Half written');
  assert.ok(!h.reads().includes(otherRequest.row._id), 'the other request stays unread');

  h.answers.detail = bookingDetail({ bookingId: ids.otherBooking, branchId: ids.otherBranch });
  h.answer('Discard and open');
  assert.equal(h.moves.length, before + 1);
  const tree = await h.arrive();
  assert.deepEqual([editor(tree), draft(tree), stars(tree)], ['Rate your visit', '', 0], 'no text carries over');
  assert.deepEqual(highlighted(tree), [ids.otherBooking]);
});

test('an untouched editor simply gives way, and one that is saving is never interrupted', async () => {
  const h = app({ reply: { rows: [request.row, otherRequest.row], write: 'hold' } });
  await h.open();
  h.answers.detail = bookingDetail({ bookingId: ids.otherBooking, branchId: ids.otherBranch });
  h.tap(otherRequest.push);
  assert.deepEqual([h.alerts.length, opened(h.moves).length], [0, 2]);
  assert.deepEqual(highlighted(await h.arrive()), [ids.otherBooking]);
  await h.fill(5);
  await h.press('Submit review');
  await h.tapRow(request);
  assert.equal(opened(h.moves).length, 2);
  assert.match(h.alerts.at(-1)[0], /still being saved/);
  assert.equal(h.writes().length, 1);
});

test('a review the customer starts during the check is not replaced when the answer arrives', async () => {
  const mine = bookingDetail({ bookingId: ids.otherBooking });
  const h = app({ reply: { detail: 'hold', past: pastBookings([mine]) } });
  await h.open();
  await h.press('Write review');
  await h.fill(2, 'My own words');
  h.held(detailUrl(ids.booking)).answer(reviewCases.actionable);
  let tree = await h.bookings();
  assert.deepEqual([draft(tree), stars(tree)], ['My own words', 1]);
  assert.deepEqual(h.reads(), [], 'the requested editor has not opened yet');
  await h.press(/^Close review$/);
  tree = await h.press('Write review');
  assert.deepEqual([editor(tree), draft(tree)], ['Rate your visit', '']);
  assert.deepEqual(h.reads(), READ);
});

test('an open cancellation is kept unless the customer closes it, and never while it is being sent', async () => {
  const soon = { _id: ids.otherBooking, statusId: { name: 'CONFIRMED' }, bookingDate: '2026-12-24T00:00:00.000Z', startTime: '15:00' };
  const terms = { bookingId: ids.otherBooking, code: null, depositPaid: true, isLateCancel: false };
  const reply = { upcoming: ok({ bookings: [soon] }),
    eligibility: ok({ ...terms, status: 'CONFIRMED', eligible: true, forfeitsDeposit: true, refundsDeposit: false }),
    refund: ok({ ...terms, bookingStatus: 'CONFIRMED', cancellationEligible: true, currency: 'PKR', totalAmount: 800,
      depositAmount: 240, forfeitedAmount: 240, estimatedRefundAmount: 0, refundPercentage: 0 }) };
  const h = app({ reply });
  await h.bookings();
  await h.press('View appointment');
  await h.press('Cancel booking');
  h.tap(request.push);
  assert.equal(opened(h.moves).length, 0);
  assert.equal(h.alerts[0][0], 'Close the cancellation screen?');
  h.answer('Keep it open');
  assert.match(text(await h.bookings()), /Cancel this booking\?/);
  h.answer('Close and open');
  assert.equal(opened(h.moves).length, 1);
  assert.equal(editor(await h.arrive()), 'Rate your visit');
  assert.ok(!h.calls.some(call => /cancel$/.test(call.url)), 'nothing was cancelled');

  const busy = app({ reply });
  await busy.bookings();
  await busy.press('View appointment');
  await busy.press('Cancel booking');
  all(await busy.bookings(), 'TextInput')[0].props.onChangeText('Travelling');
  await busy.press('Cancel and lose deposit');
  assert.equal(busy.calls.filter(call => /cancel$/.test(call.url)).length, 1);
  busy.tap(request.push);
  assert.equal(busy.moves.length, 0);
  assert.match(busy.alerts[0][0], /still being saved/);
  assert.equal(busy.alerts[0][2], undefined, 'there is nothing to choose while it is sent');
});

test('leaving a queue is not interrupted either', async () => {
  const entry = { queueId: 'q1', status: 'WAITING', position: 2 };
  const leaving = deferred();
  const h = app({ mocks: { 'services/apiRequest': { request: async () => entry },
    'services/bookingService': { leaveQueue: () => leaving.promise }, 'hooks/useLiveRefresh': { __esModule: true, default() {} } } });
  const view = deepView(h.load('screens/Customer/Explore/QueueStatus').default, { token: 'tokA', entry }, h.mount);
  const draw = async () => { let tree; for (let i = 0; i < 6; i++) { tree = view.render(); await tick(); } return tree; };
  pressText(await draw(), 'Leave queue').props.onPress();
  h.answer('Leave queue');
  await draw();
  h.tap(request.push);
  assert.equal(h.moves.length, 0);
  assert.match(h.alerts.at(-1)[0], /still being saved/);
  leaving.resolve({ success: true, data: { queueId: 'q1' } });
  await draw();
  h.tap(request.push, 'again');
  h.events.state();
  assert.equal(h.moves.length, 0, 'the answered tap does not come back by itself');
  h.tap(otherRequest.push);
  assert.equal(h.moves.length, 1);
});

test('refreshing Bookings checks the requested visit again and never opens its editor', async () => {
  const h = app();
  await h.open();
  await h.press(/^Close review$/);
  h.answers.detail = reviewCases.editable;
  const refresh = nodes(await h.bookings()).find(n => n.props?.onPress && icon(n, 'refresh-outline').length);
  refresh.props.onPress();
  let tree = await h.bookings();
  assert.equal(editor(tree), null);
  assert.match(text(tree), /You already reviewed this visit/);
  // Offline, what was already verified stays on screen without a way to write.
  h.answers.detail = offline;
  refresh.props.onPress();
  tree = await h.bookings();
  assert.match(text(tree), /We could not open this visit/);
  h.answers.detail = reviewCases.actionable;
  assert.equal(editor(await h.press('Try again')), 'Rate your visit');
  assert.equal(h.reads().length, 1, 'one notice is marked once');
});

test('only the form a notice would close is asked about', () => {
  const h = app();
  const { holdEdits, askToLeave } = h.load('utils/unsavedEdits');
  const asked = [], went = [];
  const profile = holdEdits(() => asked.push('profile'));
  const release = holdEdits(() => asked.push('review'), 'review');
  h.tap(request.push);
  h.tap(points.push);
  assert.deepEqual([asked, h.moves.length], [['review', 'profile'], 0]);
  release();
  askToLeave(() => went.push('review'), 'review');
  askToLeave(() => went.push('rewards'));
  assert.deepEqual([went, asked.length], [['review'], 3], 'profile changes are still held for Rewards');
  profile();
});

// ---------- H. receipts, inbox and flag ----------
test('only the exact notice is marked, and malformed requests stay unread', async () => {
  const h = app();
  const target = landing(h.route(request.row)).params.reviewNotice;
  const { markOpened } = h.notices.getState();
  for (const patch of [{ branchId: ids.otherBranch }, { bookingId: ids.otherBooking }, { type: 'LOYALTY_EARNED' }, { sentAt: fixtures.NOW },
    { account: ids.otherAccount }, { notificationId: points.row._id }]) {
    assert.equal((await markOpened({ ...target, ...patch })).success, false, JSON.stringify(patch));
  }
  assert.deepEqual(h.reads(), []);
  assert.equal((await markOpened(target)).success, true);

  const bad = app({ reply: { rows: [change(request, { sentAt: 'soon' }), unknownType.row] } });
  await bad.tapRow(request);
  assert.deepEqual([bad.moves, bad.reads()], [[], []]);
  await bad.tapRow(unknownType);
  assert.deepEqual(bad.reads(), [unknownType.row._id], 'other notices are still read by a tap');
});

test('with the flag off a request only opens the inbox, and Bookings behaves as before', async () => {
  const h = app({ flag: false, reply: { past: pastBookings([reviewCases.actionable]) } });
  assert.deepEqual(h.route(request.push), inboxOf('Customer'));
  const item = all(await h.inbox(), 'FlatList')[0].props.renderItem({ item: request.row });
  assert.equal(icon(item, 'star-outline').length, 0);
  await h.tapRow(request);
  assert.deepEqual([h.moves, h.reads()], [[], READ]);
  await h.bookings();
  assert.equal(editor(await h.press('Past')), null);
  let tree = await h.press('Write review');
  assert.equal(editor(tree), 'Rate your visit');
  tree = await h.fill(5);
  h.answers.past = pastBookings([detailWith({ review: savedReview(), canReview: false, canEditReview: true })]);
  assert.match(text(await h.press('Submit review')), /Your rating · 5 ?\/5/);
  assert.equal(h.details(), 0);
});

test('one visit gives separate loyalty and review notices', () => {
  assert.notEqual(points.row._id, request.row._id);
  assert.equal(points.row.bookingId, request.row.bookingId);
  assert.ok(Date.parse(request.row.sentAt) > Date.parse(points.row.sentAt));
  const h = app();
  assert.notEqual(landing(h.route(points.row)).path, landing(h.route(request.row)).path);
});
