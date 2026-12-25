// P4-42: REVIEW_NEGATIVE opens the salon's own reviews with a neutral salon-level alert, behind m7Notices. The real
// route rules, push handler, notification store, owner salon store, inbox, reviews screen, paging hook and services
// run together. Only the HTTP client, the session and React Navigation are replaced.
const test = require('node:test');
const assert = require('node:assert/strict');
const { StackRouter } = require('@react-navigation/core');
const ui = require('./support/ui.cjs');
const fixtures = require('./support/m7Fixtures.cjs');

const { loader, deferred, pressText, nodes, text, all, icon, labelled, native, hookRuntime, session, zustand, base, tick,
  deepView, landing } = ui;
const { ids, ok, errors, alerts, badAlerts, request, points, completedGeneric, unreadCount, ownerSalons, multiRole, otherReviews,
  ownerReviews, review, NOW } = fixtures;
const { aggregate, anchored, withReview, aggregateWithReview, missingReview, later, otherSalon, foreignSalon } = alerts;
const copy = value => structuredClone(value);
const OWNER = { _id: ids.owner, roles: ['SALON_OWNER'] };
const REVIEWS = 'Owner/OwnerReviews';
const TITLE = 'Recent feedback needs attention';
const TAG = 'One of the recent reviews';
const [A, B] = [ids.branch, ids.otherBranch];
const offline = errors.network;

// Pages of ordinary reviews for whichever salon is asked for. `on` puts the related review on that page.
const pagesOf = (total, on, extra = {}) => (page, branchId) => {
  const rows = otherReviews(page, branchId);
  rows[0].rating = 1; // a low score is not a reason to be highlighted
  if (page === on) rows[4] = { ...review, branchId, ...extra };
  return ownerReviews(rows, { page, total: total * 10 });
};

function app({ flag = true, user = OWNER, home = 'Owner', signedIn = true, last = null, onboarding = false, screens = ['OwnerTabs', 'Notifications', 'OwnerReviews'],
  reply = {}, mocks = {}, goBack = () => {} } = {}) {
  const member = { token: 'tokA', isAuthenticated: true, isInitializing: false, user };
  const { store, sign } = session(signedIn ? member : { token: null, isAuthenticated: false, isInitializing: true, user: null });
  const { react, mount } = hookRuntime();
  const calls = [], moves = [], events = {}, alertsShown = [];
  const nav = { ready: signedIn, screens };
  const answers = { salons: ownerSalons.two, reviews: pagesOf(1), rows: Object.values(alerts).map(e => e.row), unread: 3, ...reply };
  // A reply can be a value, an Axios rejection or a function; 'hold' waits for the test.
  const send = (method, url, config, answer) => {
    const { page, branchId } = config?.params ?? {};
    const call = { method, url, page, branchId, token: config?.headers?.Authorization, ...deferred() };
    call.answer = value => (value?.isAxiosError ? call.reject(value) : call.resolve({ data: copy(value) }));
    calls.push(call);
    const value = typeof answer === 'function' ? answer(page, branchId, call) : answer;
    if (value !== 'hold') call.answer(value);
    return call.promise;
  };
  const api = {
    get: (url, config) => send('GET', url, config, url === '/api/owner/salons' ? answers.salons : url === '/api/owner/reviews' ? answers.reviews
      : /unread-count$/.test(url) ? unreadCount(answers.unread)
        : answers.inbox ?? ok({ notifications: answers.rows, pagination: { page: 1, limit: 20, total: answers.rows.length, totalPages: 1 } })),
    // Like the server, later lists return the row as read.
    patch: (url, body, config) => send('PATCH', url, config, answers.read ?? (() => {
      answers.rows = answers.rows.map(row => (url.includes(row._id) ? { ...row, isRead: true, readAt: NOW } : row));
      return ok(answers.rows.find(row => url.includes(row._id)));
    })),
    post: url => { throw new Error('Nothing is posted by this feature: ' + url); },
  };
  const screen = () => {
    const listeners = { focus: new Set(), blur: new Set() };
    const props = { route: { params: undefined }, navigation: {
      focused: false, isFocused: () => props.navigation.focused, goBack, navigate: (...args) => moves.push(args),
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
  const reviewsProps = screen(), inboxProps = screen();
  const ref = {
    isReady: () => nav.ready,
    getRootState: () => ({ index: 0, routeNames: ['Customer', 'Barber', 'Owner'],
      routes: [{ name: home, ...(home === 'Owner' && nav.screens && { state: { routeNames: nav.screens } }) }] }),
    addListener: (name, fn) => { events[name] = fn; return () => {}; },
    navigate: (...args) => { moves.push(args); },
  };
  const cache = { value: last };
  const load = loader({ ...base, react, zustand,
    'react-native': { ...native, Alert: { alert: (...args) => alertsShown.push(args) } },
    'expo-notifications': { getLastNotificationResponse: () => cache.value, clearLastNotificationResponse: () => { cache.value = null; } },
    '@react-navigation/native': {
      useNavigation: () => reviewsProps.navigation,
      // Same rules as the library: once per focus, and again when the callback changes while focused.
      useFocusEffect: effect => react.useEffect(() => {
        let ran = false, stop;
        const run = () => { if (!ran) { stop = effect(); ran = true; } };
        const { navigation } = reviewsProps;
        if (navigation.isFocused()) run();
        const offFocus = navigation.addListener('focus', run);
        const offBlur = navigation.addListener('blur', () => { stop?.(); stop = undefined; ran = false; });
        return () => { stop?.(); offFocus(); offBlur(); };
      }, [effect]),
    },
    'utils/featureFlags': { supports: name => (flag && name === 'm7Notices') || (onboarding && name === 'salonOnboarding') },
    'navigation/navigationRef': { __esModule: true, default: ref },
    'services/api': { __esModule: true, default: api },
    'services/pushNotificationService': { __esModule: true, default: {
      addNotificationResponseListener: fn => { events.tap = fn; }, addNotificationReceivedListener: fn => { events.foreground = fn; } } },
    'store/useAuthStore': { __esModule: true, default: store },
    'services/ownerStaffService': { __esModule: true, default: { locateSubstitute: () => new Promise(() => {}) } },
    'services/apiRequest': { request: () => new Promise(() => {}) },
    'services/appointmentActions': { proposalOf: () => null, paymentOpen: () => false, customerAction() {}, actionError: String },
    'screens/Customer/Bookings/CancelBooking': { __esModule: true, default: 'CancelBooking' },
    ...mocks,
  });
  const notices = load('store/useNotificationStore').default;
  const salons = load('store/useOwnerSalonStore').default;
  mount(() => load('hooks/usePushNotificationHandler').default(), {}).render();
  const views = {}, frames = [];
  const draw = async (name, times = 12) => {
    views[name] ??= deepView(load(name === 'inbox' ? 'screens/shared/notifications/NotificationsScreen'
      : 'screens/Owner/Hub/OwnerReviewsScreen').default, name === 'inbox' ? inboxProps : reviewsProps, mount);
    let tree;
    for (let i = 0; i < times; i++) { // The list draws its header itself, so it is read next to the screen.
      const root = views[name].render();
      tree = [root, all(root, 'FlatList')[0]?.props.ListHeaderComponent];
      if (name === 'reviews') frames.push(tree);
      await tick();
    }
    return tree;
  };
  const h = {
    alerts: alertsShown, calls, moves, nav, sign, answers, notices, salons, events, load, mount, frames,
    answer: title => alertsShown.at(-1)[2].find(button => button.text === title).onPress?.(),
    member: next => sign({ ...member, ...next }),
    route: (data, roles = user.roles, options) => load('utils/noticeRoute').routeOrInbox(data, roles, ids.owner, options),
    restore: () => { sign(member); nav.ready = true; events.ready(); },
    guest: () => sign({ token: null, isAuthenticated: false, isInitializing: false, user: null }),
    tap: (push, identifier = 'x') => events.tap({ notification: { request: { identifier, content: { data: copy(push) } } } }),
    asked: branchId => calls.filter(call => call.url === '/api/owner/reviews' && (!branchId || call.branchId === branchId)).map(call => call.page),
    held: () => calls.filter(call => call.url === '/api/owner/reviews').at(-1),
    lists: () => calls.filter(call => call.url === '/api/owner/salons'),
    reads: () => calls.filter(call => call.method === 'PATCH').map(call => call.url.match(/[a-f\d]{24}/)[0]),
    screen: times => { inboxProps.navigation.set(false); reviewsProps.navigation.set(true); return draw('reviews', times); },
    params: () => reviewsProps.route.params,
    // Carries the last navigate() to the reviews screen.
    arrive: (move = moves.at(-1), times) => {
      const { path, params } = landing(move);
      assert.equal(path, REVIEWS);
      reviewsProps.route = { params };
      return h.screen(times);
    },
    open: async (event, key, times) => { h.tap(event.push, key); return h.arrive(undefined, times); },
    leave: () => reviewsProps.navigation.set(false),
    remount: () => { views.reviews.unmount(); delete views.reviews; },
    inbox: () => { reviewsProps.navigation.set(false); inboxProps.navigation.set(true); return draw('inbox', 6); },
    tapRow: async row => {
      const list = all(await h.inbox(), 'FlatList')[0];
      list.props.renderItem({ item: row }).props.onPress();
      return draw('inbox', 6);
    },
    press: async (label, times) => {
      const screen = await h.screen(1);
      const pager = all(screen, 'FlatList')[0]?.props.ListFooterComponent;
      const tree = [screen, pager && pager.type(pager.props)];
      (typeof label === 'string' ? pressText(tree, label) : labelled(tree, label)).props.onPress();
      return h.screen(times);
    },
    salon: async (name, times) => {
      radios(await h.screen(1)).find(n => text(n).startsWith(name)).props.onPress();
      return h.screen(times);
    },
  };
  return h;
}

const radios = tree => nodes(tree).filter(n => n.props?.accessibilityRole === 'radio');
const chosen = tree => radios(tree).filter(n => n.props.accessibilityState.checked).map(n => text(n).split(' · ')[0]);
const cards = tree => all(tree, 'FlatList').flatMap(list => list.props.data.map(item => ({ id: item._id, node: list.props.renderItem({ item }) })));
const marked = tree => cards(tree).filter(card => text(card.node).includes(TAG)).map(card => card.id);
const banner = tree => text(tree).includes(TITLE);
const pageNo = tree => text(all(tree, 'FlatList')[0]?.props.ListFooterComponent.props.page);
const shown = tree => cards(tree).map(card => text(card.node));
const inboxOf = root => [root, { screen: 'Notifications', initial: false }];
const change = (event, row, data) => ({ ...event.row, ...row, data: { ...event.row.data, ...data } });
const withRoles = roles => ({ ...OWNER, roles });

// ---------- A. contract and routes ----------
test('every valid alert opens the owner reviews of the salon it names, from a row, a socket row or a push', () => {
  const h = app();
  const { opensOwnerReviews, closesForms } = h.load('utils/noticeRoute');
  for (const event of Object.values(alerts)) for (const data of [event.row, event.socket.data, event.push, { ...event.row, isRead: true }]) {
    const route = h.route(data);
    const { path, params } = landing(route);
    assert.equal(path, REVIEWS);
    assert.deepEqual([route[1].pop, route[1].initial], [true, false]);
    const { feedbackAlert, ...target } = params;
    assert.deepEqual(target, { branchId: event.push.branchId, alertId: event.push.alertId, notificationId: event.push.notificationId,
      ...(event.push.reviewId && { reviewId: event.push.reviewId }) });
    assert.deepEqual(feedbackAlert, { type: 'REVIEW_NEGATIVE', account: ids.owner, sentAt: event.push.sentAt,
      ...(event.push.bookingId && { bookingId: event.push.bookingId }) });
    assert.deepEqual([opensOwnerReviews(route), closesForms(route)], [true, 'ownerReviews']);
  }
});

test('an alert that breaks the contract stays in the owner inbox', () => {
  const h = app();
  const bad = { 'other nested type': change(aggregate, {}, { type: 'LOYALTY_EARNED' }), 'other nested notice': change(aggregate, {}, { notificationId: points.row._id }),
    'bad notice id': change(aggregate, { _id: 'x' }), 'no role': change(aggregate, {}, { recipientRole: undefined }),
    'role outside data': { ...change(aggregate, {}, { recipientRole: undefined }), recipientRole: 'SALON_OWNER' },
    'no account': change(aggregate, { userId: undefined }), 'push without a notice id': { ...aggregate.push, notificationId: undefined },
    'push without a role': { ...aggregate.push, recipientRole: undefined }, 'push without an account': { ...aggregate.push, recipientId: undefined },
    'bad booking': { ...aggregate.push, bookingId: 'x' }, 'bad nested booking': change(aggregate, {}, { bookingId: 'x' }),
    'push with the branch only in data': { ...aggregate.push, branchId: undefined, data: { branchId: A } },
    'push with the alert only in data': { ...aggregate.push, alertId: undefined, data: { alertId: 'trend-a1' } },
    'row with the branch only outside data': change(aggregate, { branchId: A }, { branchId: undefined }),
    'row with the alert only outside data': change(aggregate, { alertId: 'trend-a1' }, { alertId: undefined }) };
  for (const name of ['missingBranch', 'missingAlertId', 'conflictingAlert', 'conflictingReview', 'conflictingBooking']) {
    Object.assign(bad, { [`${name} row`]: badAlerts[name].row, [`${name} push`]: badAlerts[name].push });
  }
  for (const value of ['', ' ', 'two words', 'x'.repeat(300), 42, true, {}, ['trend-a1']]) {
    bad[`push alert ${JSON.stringify(value).slice(0, 20)}`] = { ...aggregate.push, alertId: value };
    bad[`row alert ${JSON.stringify(value).slice(0, 20)}`] = change(aggregate, {}, { alertId: value });
  }
  for (const value of ['x', 42, {}, [A]]) bad[`branch ${JSON.stringify(value)}`] = { ...aggregate.push, branchId: value };
  bad['other branch'] = change(aggregate, { branchId: B });
  for (const sentAt of [undefined, null, '', 'yesterday', '1', '2026-12-22', '2026-13-45T12:00:00.000Z', 1766404800000]) {
    bad[`row sent at ${sentAt}`] = { ...aggregate.row, sentAt };
    bad[`push sent at ${sentAt}`] = { ...aggregate.push, sentAt };
  }
  for (const [name, data] of Object.entries(bad)) assert.deepEqual(h.route(data), inboxOf('Owner'), name);
});

test('alert ids have no assumed format and a malformed optional review id is only left out', () => {
  const h = app();
  for (const alertId of ['1', '665f1f77bcf86cd799439011', 'c2b8f0e2-6d5a-4c43-9df4-0a6f3b1f8a11', 'salon:2026-12-22T10:30Z']) {
    for (const data of [{ ...aggregate.push, alertId }, change(aggregate, {}, { alertId })]) assert.equal(landing(h.route(data)).params.alertId, alertId);
  }
  for (const reviewId of ['x', 42, {}, '']) for (const data of [{ ...aggregate.push, reviewId }, change(aggregate, {}, { reviewId })]) {
    const { path, params } = landing(h.route(data));
    assert.deepEqual([path, 'reviewId' in params], [REVIEWS, false], JSON.stringify(reviewId));
  }
  for (const bookingId of [null, undefined]) assert.equal('bookingId' in landing(h.route({ ...aggregate.push, bookingId })).params.feedbackAlert, false);
});

test('another recipient, a contradictory role and a role not held never reach the reviews', () => {
  const h = app({ user: withRoles(multiRole.ownerCustomer) });
  for (const data of [{ ...aggregate.push, recipientId: ids.otherAccount }, change(aggregate, { userId: ids.otherAccount }),
    change(aggregate, {}, { recipientId: ids.otherAccount }), { ...aggregate.push, data: { recipientRole: 'CUSTOMER' } },
    { ...aggregate.row, recipientRole: 'CUSTOMER' }, { ...aggregate.push, recipientRole: 'BARBER' }, { ...aggregate.push, recipientRole: 'ADMIN' }]) {
    assert.equal(h.route(data), null);
  }
  for (const data of [badAlerts.wrongRole.push, badAlerts.wrongRole.row]) assert.deepEqual(h.route(data), inboxOf('Customer'));
  assert.equal(h.route(aggregate.push, ['CUSTOMER']), null);
  for (const roles of Object.values(multiRole)) assert.equal(landing(h.route(aggregate.push, roles)).path, REVIEWS);
  // With no role named the notice type alone does not open the reviews.
  assert.deepEqual(h.route({ ...aggregate.push, recipientRole: undefined }, multiRole.ownerBarber, { currentRole: 'BARBER' }), inboxOf('Barber'));
});

test('with the flag off an alert keeps its plain inbox behaviour', async () => {
  const h = app({ flag: false });
  for (const event of Object.values(alerts)) for (const data of [event.row, event.push]) assert.deepEqual(h.route(data), inboxOf('Owner'));
  h.tap(withReview.push);
  assert.deepEqual(h.moves, [inboxOf('Owner')]);
  await h.tapRow(aggregate.row);
  assert.deepEqual(h.reads(), [aggregate.row._id]);
  assert.equal(h.moves.length, 1);
  assert.deepEqual(icon(all(await h.inbox(), 'FlatList')[0].props.renderItem({ item: aggregate.row }), 'chatbubble-ellipses-outline'), []);
  // Even if such params appeared, the screen would not switch salon or show an alert.
  const { branchId, alertId, notificationId, sentAt } = otherSalon.push;
  const tree = await h.arrive(['Owner', { screen: 'OwnerReviews', params: { branchId, alertId, notificationId,
    feedbackAlert: { type: 'REVIEW_NEGATIVE', account: ids.owner, sentAt } } }]);
  assert.deepEqual([banner(tree), chosen(tree), h.asked()], [false, [], []]);
});

test('owner alerts, substitutes, customer and barber notices never share a destination', () => {
  const h = app();
  const { opensRewards, opensReview, opensOwnerReviews } = h.load('utils/noticeRoute');
  const kind = (data, roles) => { const route = h.route(data, roles); return [landing(route).path, opensRewards(route), opensReview(route), opensOwnerReviews(route)]; };
  assert.deepEqual(kind(anchored.push), [REVIEWS, false, false, true]);
  const customer = event => ({ ...event.push, recipientId: ids.owner });
  assert.deepEqual(kind(customer(points), ['CUSTOMER']), ['Customer/CustomerTabs/Profile/CustomerProfile', true, false, false]);
  assert.deepEqual(kind(customer(request), ['CUSTOMER']), ['Customer/CustomerTabs/Bookings', false, true, false]);
  const plain = { ...anchored.push, alertId: undefined };
  assert.deepEqual(kind({ ...plain, type: 'SUBSTITUTE_NEEDED' }), ['Owner/Notifications', false, false, false]);
  assert.equal(h.route({ ...plain, type: 'SUBSTITUTE_NEEDED' })[1].params.ownerBooking.branchId, A);
  assert.deepEqual(kind({ ...plain, type: 'BOOKING_REQUEST', recipientRole: 'BARBER' }, ['BARBER']), ['Barber/BookingRequestDetails', false, false, false]);
  assert.deepEqual(kind(customer(completedGeneric), ['CUSTOMER']), ['Customer/Notifications', false, false, false]);
  assert.equal(opensOwnerReviews(null) || opensOwnerReviews(['Owner', { screen: 'OwnerReviews' }]) ||
    opensOwnerReviews(['Customer', { screen: 'OwnerReviews', params: { feedbackAlert: {} } }]), false);
});

test('the route reuses an open reviews screen, keeps other screens below it and leaves Back working', () => {
  const [, target] = app().route(aggregate.row);
  const router = StackRouter({ initialRouteName: 'OwnerTabs' });
  const options = { routeNames: ['OwnerTabs', 'Notifications', 'OwnerReviews', 'OwnerServices'], routeParamList: {}, routeGetIdList: {} };
  const go = (state, name, extra) => router.getStateForAction(state, { type: 'NAVIGATE', payload: { name, ...extra } }, options);
  const names = state => state.routes.map(route => route.name);
  const alert = { params: target.params, pop: target.pop };
  const start = router.getInitialState(options);
  assert.deepEqual(names(go(start, target.screen, alert)), ['OwnerTabs', 'OwnerReviews']);
  assert.deepEqual(names(go(go(start, 'Notifications'), target.screen, alert)), ['OwnerTabs', 'Notifications', 'OwnerReviews']);
  const twice = go(go(go(start, target.screen, alert), 'Notifications'), target.screen, alert);
  assert.deepEqual(names(twice), ['OwnerTabs', 'OwnerReviews']);
  assert.equal(names(go(twice, target.screen, alert)).length, 2);
});

// ---------- B. push, cold start, inbox ----------
test('a background tap and an inbox tap both open the salon with the alert and mark only that notice', async () => {
  const pushed = app();
  const tree = await pushed.open(aggregate);
  assert.deepEqual([banner(tree), chosen(tree), marked(tree)], [true, ['Gulshan Cuts'], []]);
  assert.match(text(tree), /We've noticed a change in recent customer feedback for this salon\. Review the latest feedback to see where you can improve\./);
  assert.equal(cards(tree).length, 10);
  assert.deepEqual([pushed.asked(), pushed.lists().length, pushed.reads()], [[1], 1, [aggregate.row._id]]);

  const h = app();
  await h.tapRow(anchored.row);
  assert.deepEqual(h.reads(), [], 'the inbox leaves the receipt to the reviews screen');
  assert.equal(landing(h.moves[0]).path, REVIEWS);
  assert.equal(banner(await h.arrive()), true);
  assert.deepEqual(h.reads(), [anchored.row._id]);
});

test('a cold start waits for the session, the navigator and the owner gate, then opens once', async () => {
  const push = { notification: { request: { identifier: 'cold', content: { data: copy(otherSalon.push) } } } };
  const h = app({ signedIn: false, last: push, screens: null });
  assert.deepEqual(h.moves, []);
  h.restore();
  assert.deepEqual(h.moves, [], 'the gate is still deciding');
  h.nav.screens = ['OwnerTabs', 'Notifications', 'OwnerReviews'];
  h.events.state();
  h.events.state();
  assert.equal(h.moves.length, 1);
  const tree = await h.arrive();
  assert.deepEqual([banner(tree), chosen(tree), h.asked()], [true, ['Clifton Grooming Lounge'], [1]]);
  h.tap(otherSalon.push, 'cold');
  assert.equal(h.moves.length, 1, 'the same delivery is handled once');
});

test('registration-only owners, denied owners and other accounts never receive the reviews route', () => {
  const h = app({ screens: ['OwnerApplications', 'OwnerApplicationForm'] });
  h.tap(aggregate.push);
  assert.deepEqual(h.moves, [['Owner']]);
  h.nav.screens = ['OwnerTabs', 'Notifications', 'OwnerReviews'];
  h.events.state();
  assert.equal(h.moves.length, 1, 'the tap was dropped');
  const late = app({ screens: null });
  late.tap(aggregate.push);
  late.member({ user: { ...OWNER, _id: ids.otherAccount } });
  late.nav.screens = ['OwnerTabs', 'Notifications', 'OwnerReviews'];
  late.events.state();
  assert.deepEqual(late.moves, []);
  const demoted = app({ screens: null });
  demoted.tap(aggregate.push);
  demoted.member({ user: withRoles(['CUSTOMER']) });
  demoted.events.state();
  assert.deepEqual(demoted.moves, []);
});

test('foreground delivery never navigates and a repeated delivery makes no second screen or alert', async () => {
  const h = app();
  h.events.foreground();
  h.notices.getState().addNotification(copy(aggregate.row));
  await tick();
  assert.deepEqual(h.moves, []);
  h.tap(aggregate.push);
  h.tap(aggregate.push);
  assert.equal(h.moves.length, 1);
  await h.arrive();
  // The same alert from the inbox while it is on screen: one alert, one receipt.
  await h.tapRow(aggregate.row);
  const tree = await h.arrive();
  assert.equal(text(tree).split(TITLE).length, 2);
  assert.deepEqual(h.reads(), [aggregate.row._id]);
});

test('an alert is used once: Back, a revisit and a remount do not bring it back, a later tap does', async () => {
  const h = app();
  await h.open(withReview);
  assert.deepEqual(Object.values(h.params()).filter(value => value !== undefined), []);
  const move = h.moves.at(-1);
  h.leave();
  assert.equal(banner(await h.screen()), false);
  h.remount();
  assert.equal(banner(await h.screen()), false);
  assert.equal(banner(await h.arrive(move)), false, 'the same params delivered again by the navigator');
  await h.tapRow({ ...withReview.row, isRead: true });
  assert.equal(banner(await h.arrive()), true);
  assert.equal(h.reads().length, 1);
});

// ---------- C. salons and accounts ----------
test('an alert for another salon never shows the first salon while it loads', async () => {
  const h = app({ reply: { reviews: (page, branchId) => (branchId === B ? 'hold' : pagesOf(4)(page, branchId)) } });
  await h.screen();
  await h.salon('Gulshan Cuts');
  await h.press('Next');
  assert.deepEqual([pageNo(await h.screen()), h.asked()], ['2', [1, 2]]);
  h.frames.length = 0;
  let tree = await h.open(otherSalon);
  assert.ok(h.frames.every(frame => cards(frame).length === 0), 'no review of the first salon is drawn');
  assert.ok(h.frames.every(frame => !chosen(frame).includes('Gulshan Cuts')));
  assert.deepEqual([banner(tree), h.asked(B), h.reads()], [false, [1], []]);
  h.held().answer(pagesOf(1)(1, B));
  tree = await h.screen();
  assert.deepEqual([banner(tree), chosen(tree), cards(tree).length, h.reads()], [true, ['Clifton Grooming Lounge'], 10, [otherSalon.row._id]]);
  assert.match(text(tree), /Clifton Grooming Lounge.*Recent feedback needs attention|Recent feedback needs attention.*Clifton Grooming Lounge/);
  assert.equal(h.salons.getState().selectedId, B);
});

test('an alert for the salon already open starts from its newest page', async () => {
  const h = app({ reply: { reviews: pagesOf(4) } });
  await h.screen();
  await h.salon('Gulshan Cuts');
  await h.press('Next');
  const tree = await h.open(aggregate);
  assert.deepEqual([banner(tree), pageNo(tree), h.asked()], [true, '1', [1, 2, 1]]);
  assert.equal(pageNo(await h.press('Next')), '2', 'normal paging still works');
  assert.equal(banner(await h.screen()), true);
});

test('the salon list is read once, shared while it loads, and read again only when the salon is missing', async () => {
  const held = app({ reply: { salons: 'hold' } });
  let tree = await held.open(otherSalon);
  assert.deepEqual([held.lists().length, held.asked(), banner(tree)], [1, [], false]);
  held.lists()[0].answer(ownerSalons.two);
  tree = await held.screen();
  assert.deepEqual([held.lists().length, banner(tree), held.asked()], [1, true, [1]]);

  // A salon approved after the list was read.
  const h = app({ reply: { salons: ownerSalons.one } });
  await h.screen();
  h.answers.salons = ownerSalons.two;
  tree = await h.open(otherSalon);
  assert.deepEqual([h.lists().length, banner(tree), chosen(tree)], [2, true, ['Clifton Grooming Lounge']]);
});

test('a salon the account cannot open gives a neutral message and no other salon as its target', async () => {
  const cases = { foreign: [foreignSalon, ownerSalons.two], removed: [otherSalon, ownerSalons.one], none: [aggregate, ownerSalons.none],
    denied: [aggregate, errors.statsForbidden], 'approval withdrawn': [otherSalon, { ...ownerSalons.two, data: { ...ownerSalons.two.data,
      salons: [ownerSalons.two.data.salons[0], { ...ownerSalons.two.data.salons[1], approvalStatus: 'PENDING' }] } }],
    deleted: [otherSalon, { ...ownerSalons.two, data: { ...ownerSalons.two.data, salons: [ownerSalons.two.data.salons[0], { ...ownerSalons.two.data.salons[1], isDeleted: true }] } }] };
  for (const [name, [event, salons]] of Object.entries(cases)) {
    const h = app({ reply: { salons } });
    const tree = await h.open(event);
    assert.match(text(tree), /This salon's feedback is not available on your account right now/, name);
    assert.deepEqual([banner(tree), chosen(tree), cards(tree).length, h.asked(), h.reads()], [false, [], 0, [], []], name);
    assert.ok(h.lists().length <= 2, name);
    assert.doesNotMatch(text(tree), /trend-|You do not have access/, name);
  }
  // Choosing a salon by hand returns to the ordinary screen, also when there is only one.
  for (const [salons, event] of [[ownerSalons.one, otherSalon], [ownerSalons.two, foreignSalon]]) {
    const h = app({ reply: { salons } });
    await h.open(event);
    const tree = await h.salon('Gulshan Cuts');
    assert.deepEqual([banner(tree), chosen(tree), cards(tree).length, h.reads()], [false, ['Gulshan Cuts'], 10, []]);
  }
});

test('a failed salon check can be tried again and only then opens the salon', async () => {
  const h = app({ reply: { salons: offline } });
  let tree = await h.open(otherSalon);
  assert.match(text(tree), /We could not check your salons/);
  assert.deepEqual([banner(tree), h.asked(), h.reads()], [false, [], []]);
  h.answers.salons = ownerSalons.two;
  tree = await h.press('Try again');
  assert.deepEqual([banner(tree), chosen(tree), h.reads()], [true, ['Clifton Grooming Lounge'], [otherSalon.row._id]]);
});

test('the server refusing the salon removes the alert and its reviews', async () => {
  for (const [name, error] of Object.entries({ forbidden: errors.reviewsForbidden, gone: errors.reviewsBranchNotFound })) {
    const h = app({ reply: { reviews: error } });
    const tree = await h.open(aggregate);
    assert.match(text(tree), /This salon's feedback is not available on your account right now/, name);
    assert.doesNotMatch(text(tree), /This salon is not yours|Salon not found/);
    assert.deepEqual([banner(tree), cards(tree).length, h.reads()], [false, 0, []], name);
    assert.deepEqual([h.asked(), h.lists().length], [[1], 2], 'asked once, and the salon list is refreshed once');
  }
  // Access lost while the alert was already showing.
  const h = app();
  await h.open(aggregate);
  h.answers.reviews = errors.reviewsForbidden;
  all(await h.screen(1), 'FlatList')[0].props.onRefresh();
  const tree = await h.screen();
  assert.deepEqual([banner(tree), cards(tree).length], [false, 0]);
});

test('a manual salon choice cancels the alert and its lookup', async () => {
  const h = app({ reply: { reviews: (page, branchId) => (branchId === A && page === 2 ? 'hold' : pagesOf(3)(page, branchId)) } });
  await h.open(withReview);
  const pending = h.held();
  let tree = await h.salon('Clifton Grooming Lounge');
  assert.deepEqual([banner(tree), chosen(tree)], [false, ['Clifton Grooming Lounge']]);
  pending.answer(pagesOf(3, 2)(2, A));
  tree = await h.screen();
  assert.deepEqual([banner(tree), marked(tree), pageNo(tree), h.asked(A), h.reads()], [false, [], '1', [1, 2], []]);
  tree = await h.salon('Gulshan Cuts');
  assert.deepEqual([banner(tree), marked(tree)], [false, []], 'the old alert does not come back');
});

test('logout, another account and a lost role drop the alert and ignore late answers', async () => {
  const ends = { logout: h => h.guest(), account: h => h.member({ user: { ...OWNER, _id: ids.otherAccount } }),
    role: h => h.member({ user: withRoles(['CUSTOMER']) }) };
  for (const [name, end] of Object.entries(ends)) for (const stage of ['salons', 'reviews', 'lookup', 'shown']) {
    const h = app({ reply: { salons: stage === 'salons' ? 'hold' : ownerSalons.two, reviews: (page, branchId) =>
      (stage === 'reviews' || (stage === 'lookup' && page === 2) ? 'hold' : pagesOf(2)(page, branchId)) } });
    await h.open(stage === 'shown' ? aggregate : withReview);
    const before = h.reads().length, waiting = stage === 'salons' ? h.lists()[0] : h.held();
    end(h);
    waiting.answer(stage === 'salons' ? ownerSalons.two : pagesOf(2, 2)(waiting.page, A));
    await tick(); // the answer lands before the screen draws again
    const tree = await h.screen();
    assert.deepEqual([banner(tree), marked(tree), h.reads().length], [false, [], before], `${name} during ${stage}`);
    if (stage === 'salons') assert.equal(h.salons.getState().selectedId, '', `${name}: no salon is selected afterwards`);
    h.member({});
    assert.equal(banner(await h.screen()), false, `${name} during ${stage}: signing in again does not bring it back`);
    assert.equal(cards(tree).length, 0, `${name} during ${stage}`);
  }
});

test('choosing a salon while the alert is still being checked wins over it', async () => {
  const h = app({ reply: { salons: ownerSalons.one } });
  await h.screen();
  h.answers.salons = 'hold';
  await h.open(otherSalon);
  await h.salon('Gulshan Cuts');
  h.lists().at(-1).answer(ownerSalons.two);
  await h.screen();
  assert.equal(h.salons.getState().selectedId, A, 'the late answer does not change the choice');
  assert.deepEqual([banner(await h.screen()), h.reads()], [false, []]);
});

test('the same alert arriving twice while it opens is one salon check and one lookup', async () => {
  const h = app({ reply: { salons: 'hold', reviews: (page, branchId) => (page === 2 ? 'hold' : pagesOf(3)(page, branchId)) } });
  await h.open(withReview, 'push');
  await h.arrive(h.route(withReview.row));
  h.lists()[0].answer(ownerSalons.two);
  await h.screen();
  await h.arrive(h.route(withReview.row));
  assert.deepEqual([h.lists().length, h.asked()], [1, [1, 2]]);
  h.held().answer(pagesOf(3, 2)(2, A));
  assert.deepEqual([marked(await h.screen()), h.reads()], [[ids.review], [withReview.row._id]]);
});

// Nothing of the salon may be left: no review, no rating, no salon name, no alert.
const locked = (h, tree, name) => {
  assert.deepEqual([cards(tree).length, banner(tree), marked(tree), radios(tree).length], [0, false, [], 0], name);
  assert.doesNotMatch(text(tree), /Customer feedback|Gulshan|Clifton|\d+ reviews?\b|related review/, name);
  assert.match(text(tree), /Your account cannot open salon reviews right now/, name);
  assert.ok(pressText(tree, 'Go back'), name);
};

test('losing the owner role hides the loaded reviews, ratings and alert at once and asks for nothing more', async () => {
  for (const flag of [true, false]) for (const opening of flag ? ['aggregate', 'found', 'ordinary'] : ['ordinary']) {
    const name = opening + (flag ? '' : ' with the flag off'), left = [];
    const h = app({ flag, goBack: () => left.push('back'), reply: { reviews: pagesOf(3, 1) } });
    if (opening === 'ordinary') { await h.screen(); await h.salon('Gulshan Cuts'); }
    else await h.open(opening === 'found' ? withReview : aggregate);
    const before = await h.screen();
    assert.equal(cards(before).length, 10);
    const list = all(before, 'FlatList')[0], asked = h.asked().length, lists = h.lists().length, reads = h.reads().length;
    h.member({ user: withRoles(['CUSTOMER']) });
    list.props.onRefresh(); // a refresh that was already under the finger
    locked(h, await h.screen(1), name + ', first frame');
    let tree = await h.screen();
    locked(h, tree, name);
    assert.deepEqual([h.asked().length, h.lists().length, h.reads().length], [asked, lists, reads], name);
    pressText(tree, 'Go back').props.onPress();
    assert.deepEqual(left, ['back']);
    // Access that comes back reads the reviews again instead of showing the old ones.
    h.answers.reviews = 'hold';
    h.member({});
    h.frames.length = 0;
    tree = await h.screen();
    assert.ok(h.frames.every(frame => cards(frame).length === 0), name + ': nothing old is shown');
    assert.deepEqual([h.asked().length, banner(tree)], [asked + 1, false], name);
    h.held().answer(pagesOf(1)(1, A));
    assert.equal(cards(await h.screen()).length, 10, name);
  }
});

test('losing the owner role while reviews are on their way discards the answer', async () => {
  for (const stage of ['first page', 'page two', 'ordinary']) {
    const h = app({ reply: { reviews: (page, branchId) => (page === (stage === 'page two' ? 2 : 1) ? 'hold' : pagesOf(3)(page, branchId)) } });
    if (stage === 'ordinary') { await h.screen(); await h.salon('Gulshan Cuts'); } else await h.open(withReview);
    const waiting = h.held(), asked = h.asked().length;
    h.member({ user: withRoles(['CUSTOMER']) });
    waiting.answer(pagesOf(3, 3)(waiting.page, A));
    await tick();
    const tree = await h.screen();
    locked(h, tree, stage);
    assert.deepEqual([h.asked().length, h.reads()], [asked, []], stage);
  }
});

test('losing the owner role while the inbox row loads sends no receipt', async () => {
  const inbox = ok({ notifications: [aggregate.row], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } });
  for (const roles of [['CUSTOMER'], ['BARBER'], OWNER.roles]) {
    const h = app({ reply: { inbox: 'hold' } });
    assert.equal(banner(await h.open(aggregate)), true);
    h.member({ user: withRoles(roles) });
    h.calls.filter(call => /^\/api\/notifications(?!\/)/.test(call.url)).at(-1).answer(inbox);
    await h.screen();
    assert.deepEqual(h.reads(), roles === OWNER.roles ? [aggregate.row._id] : [], roles.join());
  }
});

test('an account without the owner role reads no salon or review at all', async () => {
  const h = app({ user: withRoles(['CUSTOMER']) });
  locked(h, await h.screen(), 'customer');
  assert.deepEqual([h.lists(), h.asked()], [[], []]);
});

test('an owner who also has another role, and a refreshed token, keep the reviews', async () => {
  for (const roles of Object.values(multiRole)) {
    const h = app({ user: withRoles(roles) });
    await h.screen();
    assert.equal(cards(await h.salon('Gulshan Cuts')).length, 10);
    h.sign({ token: 'tokB' });
    assert.deepEqual([cards(await h.screen()).length, h.asked(), h.held().token], [10, [1, 1], 'Bearer tokB']);
    // Dropping the other role changes nothing.
    h.sign({ user: OWNER });
    assert.equal(cards(await h.screen()).length, 10);
  }
});

// ---------- D. optional review ----------
test('a supplied review is found on pages one to three and only it is highlighted', async () => {
  for (const on of [1, 2, 3]) {
    const h = app({ reply: { reviews: pagesOf(5, on) } });
    const tree = await h.open(on === 2 ? aggregateWithReview : withReview);
    assert.deepEqual([banner(tree), pageNo(tree), marked(tree), h.asked()], [true, String(on), [ids.review], [1, 2, 3].slice(0, on)], `page ${on}`);
    assert.deepEqual(h.reads(), [(on === 2 ? aggregateWithReview : withReview).row._id]);
    assert.match(text(tree), /A related review is highlighted in the list/);
    // Paging on, and back to it, still marks only that review.
    if (on === 1) assert.deepEqual(marked(await h.press('Next')), []);
  }
});

test('the lookup stops at three pages or the last page and never claims the review was deleted', async () => {
  for (const [pages, on, asked] of [[5, 4, [1, 2, 3]], [2, 0, [1, 2]], [1, 0, [1]]]) {
    const h = app({ reply: { reviews: pagesOf(pages, on) } });
    let tree = await h.open(withReview);
    assert.deepEqual([banner(tree), marked(tree), h.asked(), pageNo(tree)], [true, [], asked, '1'], `${pages} pages`);
    assert.match(text(tree), /We could not locate the related review in the recent reviews we checked/);
    assert.doesNotMatch(text(tree), /delet|remov|no longer/i);
    assert.deepEqual([cards(tree).length, h.reads()], [10, [withReview.row._id]]);
    if (on !== 4) continue;
    // The owner can still page past the limit, where the review is marked once it is in view.
    for (const page of ['2', '3', '4']) { tree = await h.press('Next'); assert.equal(pageNo(tree), page); }
    assert.deepEqual(marked(tree), [ids.review]);
  }
  const empty = app({ reply: { reviews: ownerReviews([]) } });
  const tree = await empty.open(missingReview);
  assert.deepEqual([banner(tree), empty.asked(), empty.reads()], [true, [1], [missingReview.row._id]]);
  assert.match(text(all(tree, 'FlatList')[0].props.ListEmptyComponent), /No reviews found/);
});

test('without a review id nothing is searched or highlighted, whatever the stars say', async () => {
  const h = app({ reply: { reviews: pagesOf(5, 1, { rating: 1 }) } });
  for (const event of [aggregate, { push: { ...aggregate.push, reviewId: 'x', sentAt: '2026-12-22T11:00:00.000Z' } }]) {
    const tree = await h.open(event);
    assert.deepEqual([banner(tree), marked(tree)], [true, []]);
    assert.doesNotMatch(text(tree), /related review/);
  }
  assert.deepEqual(h.asked(), [1, 1]);
});

test('a lookup page that fails or is malformed keeps the list, stays unread and can be tried again', async () => {
  const page2 = pagesOf(3, 2);
  const mutate = edit => { const body = copy(page2(2, A)); edit(body); return body; };
  const cases = { offline, server: errors.server, 'failed envelope': mutate(b => { b.success = false; }), 'no envelope': mutate(b => { delete b.success; }),
    'no list': mutate(b => { delete b.data.reviews; }), 'other page': mutate(b => { b.data.page = 1; }), 'bad page count': mutate(b => { b.data.totalPages = -1; }),
    'missing page count': mutate(b => { delete b.data.totalPages; }), 'rows but no pages': mutate(b => { b.data.totalPages = 0; }),
    'rows beyond the last page': mutate(b => { b.data.totalPages = 1; }), 'other salon': mutate(b => { b.data.reviews[4].branchId = B; }),
    'bad row': mutate(b => { b.data.reviews[0] = null; }), 'bad rating': mutate(b => { b.data.reviews[4].rating = 9; }) };
  for (const [name, value] of Object.entries(cases)) {
    const h = app({ reply: { reviews: (page, branchId) => (page === 2 ? value : page2(page, branchId)) } });
    let tree = await h.open(withReview);
    assert.deepEqual([banner(tree), marked(tree), cards(tree).length, h.reads()], [true, [], 10, []], name);
    assert.match(text(tree), /We could not finish looking for the related review/, name);
    if (name !== 'offline') continue;
    h.answers.reviews = page2;
    tree = await h.press('Try again');
    assert.deepEqual([marked(tree), pageNo(tree), h.asked(), h.reads()], [[ids.review], '2', [1, 2, 2], [withReview.row._id]]);
  }
  // Losing access half way takes the salon's information off the screen.
  const h = app({ reply: { reviews: (page, branchId) => (page === 2 ? errors.reviewsForbidden : page2(page, branchId)) } });
  const tree = await h.open(withReview);
  assert.deepEqual([banner(tree), cards(tree).length, h.reads()], [false, 0, []]);
});

test('a first page that cannot be read shows the usual retry, never an empty list or a receipt', async () => {
  const zero = pagesOf(1, 1)(1, A);
  zero.data.totalPages = 0; // ten reviews on no pages
  const failed = { ...ownerReviews([]), success: false }, elsewhere = ownerReviews([{ ...review, branchId: B }]);
  for (const value of [offline, failed, elsewhere, zero, ok({}), null]) {
    const h = app({ reply: { reviews: value } });
    let tree = await h.open(withReview);
    assert.match(text(tree), /Couldn't load reviews/);
    assert.deepEqual([banner(tree), cards(tree).length, h.reads()], [false, 0, []]);
    h.answers.reviews = pagesOf(1, 1);
    tree = await h.press('Try again');
    assert.deepEqual([banner(tree), marked(tree), h.reads()], [true, [ids.review], [withReview.row._id]]);
  }
});

test('the newest alert wins, also for the same salon, and a late answer changes nothing', async () => {
  const h = app({ reply: { reviews: (page, branchId) => (page === 2 ? 'hold' : pagesOf(3)(page, branchId)) } });
  await h.open(withReview, 'one');
  const old = h.held();
  let tree = await h.open(later, 'two');
  assert.deepEqual([banner(tree), pageNo(tree)], [true, '1']);
  old.answer(pagesOf(3, 2)(2, A));
  tree = await h.screen();
  assert.deepEqual([marked(tree), pageNo(tree), h.reads()], [[], '1', [later.row._id]]);
  // Same salon and booking, another alert: both can be opened and each is read on its own.
  await h.tapRow(anchored.row);
  await h.arrive();
  assert.deepEqual(h.reads(), [later.row._id, anchored.row._id]);
});

test('paging by hand during a lookup is respected, leaving the screen ends it', async () => {
  const h = app({ reply: { reviews: (page, branchId, call) => (page === 2 && call.first !== false ? 'hold' : pagesOf(4)(page, branchId)) } });
  await h.open(withReview);
  const lookup = h.held();
  h.answers.reviews = pagesOf(4, 2);
  await h.press('Next');
  let tree = await h.press('Next');
  assert.equal(pageNo(tree), '3');
  lookup.answer(pagesOf(4, 2)(2, A));
  tree = await h.screen();
  assert.deepEqual([pageNo(tree), h.reads()], ['3', [withReview.row._id]], 'the owner is not moved');
  assert.match(text(tree), /A related review is on page 2/);
  assert.deepEqual(marked(await h.press('Previous')), [ids.review]);

  const gone = app({ reply: { reviews: (page, branchId) => (page === 2 ? 'hold' : pagesOf(4)(page, branchId)) } });
  await gone.open(withReview);
  const last = gone.held();
  gone.leave();
  last.answer(pagesOf(4, 2)(2, A));
  await tick();
  tree = await gone.screen();
  assert.deepEqual([banner(tree), marked(tree), pageNo(tree), gone.reads()], [false, [], '1', []]);
});

test('a refreshed token does not repeat a finished lookup or lose the alert', async () => {
  const h = app({ reply: { reviews: pagesOf(3, 2) } });
  await h.open(withReview);
  h.member({ token: 'tokB' });
  const tree = await h.screen();
  assert.deepEqual([banner(tree), marked(tree), pageNo(tree), h.asked()], [true, [ids.review], '2', [1, 2, 2]]);
  assert.equal(h.held().token, 'Bearer tokB');
  assert.equal(h.reads().length, 1);
});

// ---------- E. display, privacy and receipts ----------
test('the alert is dismissible, accessible and says nothing about a customer, a score or a rule', async () => {
  const h = app({ reply: { reviews: pagesOf(1, 1, { aiSentiment: 'NEGATIVE', aiConfidence: 0.93, customerName: 'Hidden Person', customerId: { phone: '+923001234567' } }) } });
  let tree = await h.open(withReview);
  const all_ = [text(tree), ...shown(tree), JSON.stringify(h.held().config ?? '')].join(' ');
  assert.doesNotMatch(all_, /NEGATIVE|0\.93|93%|Hidden Person|\+92|sentiment|confidence|threshold|decline|three|\b3 negative|trend-/i);
  const close = labelled(tree, /^Dismiss this alert$/);
  assert.equal(close.props.accessibilityRole, 'button');
  const style = Object.assign({}, ...[close.props.style].flat(3));
  assert.ok(style.minWidth >= 44 && style.minHeight >= 44);
  assert.ok(nodes(tree).some(n => n.props?.accessibilityRole === 'header' && text(n) === TITLE));
  assert.ok(nodes(tree).some(n => n.props?.accessibilityLiveRegion === 'polite' && /highlighted/.test(text(n))));
  close.props.onPress();
  tree = await h.screen();
  assert.deepEqual([banner(tree), marked(tree), cards(tree).length, h.asked().length], [false, [], 10, 1]);
});

test('dismissing before the review is resolved cancels the lookup and leaves the notice unread', async () => {
  const h = app({ reply: { reviews: (page, branchId) => (page === 2 ? 'hold' : pagesOf(3)(page, branchId)) } });
  const tree = await h.open(withReview);
  assert.match(text(tree), /Looking for the related review/);
  await h.press(/^Dismiss this alert$/);
  h.held().answer(pagesOf(3, 2)(2, A));
  const after = await h.screen();
  assert.deepEqual([banner(after), marked(after), pageNo(after), h.reads()], [false, [], '1', []]);
});

test('only the exact stored alert is marked, never one that shares its salon, booking or id', async () => {
  const other = { ...anchored.row };
  const cases = { 'other alert id': change(anchored, {}, { alertId: 'trend-zz' }), 'other branch': change(anchored, {}, { branchId: B }),
    'other time': { ...other, sentAt: later.row.sentAt }, 'other type': { ...other, type: 'SUBSTITUTE_NEEDED' }, 'other account': { ...other, userId: ids.otherAccount },
    'other booking': change(anchored, { bookingId: ids.otherBooking }, { bookingId: ids.otherBooking }), 'no booking': change(anchored, { bookingId: undefined }, { bookingId: undefined }),
    'a review': change(anchored, {}, { reviewId: ids.review }), 'other role': change(anchored, {}, { recipientRole: 'CUSTOMER' }),
    'not loaded': later.row };
  for (const [name, row] of Object.entries(cases)) {
    const h = app({ reply: { rows: [row] } });
    assert.equal(banner(await h.open(anchored)), true, name);
    assert.deepEqual(h.reads(), [], name);
  }
  // Two different values for one ID are never settled by picking one of them.
  const both = (event, key, value) => ({ [`${key} above data`]: { ...event.row, [key]: value }, [`${key} in data`]: change(event, {}, { [key]: value }) });
  const disagree = { ...both(withReview, 'bookingId', ids.otherBooking), ...both(withReview, 'branchId', B), ...both(withReview, 'alertId', 'trend-zz'),
    ...both(withReview, 'reviewId', ids.otherBooking), 'recipient in data': change(withReview, {}, { recipientId: ids.otherAccount }),
    'account in data': change(withReview, {}, { userId: ids.otherAccount }), 'recipient above data': { ...withReview.row, recipientId: ids.otherAccount },
    'role above data': { ...withReview.row, recipientRole: 'CUSTOMER' }, 'type in data': change(withReview, {}, { type: 'LOYALTY_EARNED' }),
    'notice in data': change(withReview, {}, { notificationId: points.row._id }), 'unreadable booking in data': change(withReview, {}, { bookingId: 'x' }) };
  for (const [name, row] of Object.entries(disagree)) {
    const h = app({ reply: { rows: [row], reviews: pagesOf(1, 1) } });
    assert.equal(banner(await h.open(withReview)), true, name);
    assert.deepEqual(h.reads(), [], name);
  }
  // Agreeing copies, a populated booking and a genuinely absent booking are all fine.
  const agree = [[withReview, { ...withReview.row, branchId: A, alertId: withReview.push.alertId, reviewId: ids.review, recipientRole: 'SALON_OWNER' }],
    [withReview, { ...withReview.row, bookingId: { _id: ids.booking } }], [aggregate, aggregate.row], [aggregate, change(aggregate, { bookingId: null }, { bookingId: null })]];
  for (const [event, row] of agree) {
    const h = app({ reply: { rows: [row], reviews: pagesOf(1, 1) } });
    await h.open(event);
    assert.deepEqual(h.reads(), [event.row._id]);
  }
  // An aggregate has no booking to compare. A stored row that has one is not the same event.
  const h = app({ reply: { rows: [change(aggregate, { bookingId: ids.booking }, { bookingId: ids.booking })] } });
  await h.open(aggregate);
  assert.deepEqual(h.reads(), []);
});

test('a failed receipt keeps the notice unread and the reviews usable', async () => {
  const h = app({ reply: { read: offline } });
  const tree = await h.open(aggregate);
  await tick();
  assert.deepEqual([banner(tree), cards(tree).length], [true, 10]);
  assert.equal(h.notices.getState().notifications.find(row => row._id === aggregate.row._id).isRead, false);
  assert.equal(h.notices.getState().unreadCount, 3);
  assert.equal(h.reads().length, 1);
});

test('the inbox shows a feedback icon and leaves an unusable alert unread', async () => {
  const bad = [badAlerts.missingBranch.row, badAlerts.missingAlertId.row, badAlerts.conflictingAlert.row];
  const h = app({ reply: { rows: [aggregate.row] } });
  const list = all(await h.inbox(), 'FlatList')[0];
  assert.equal(icon(list.props.renderItem({ item: aggregate.row }), 'chatbubble-ellipses-outline').length, 1);
  for (const row of bad) await h.tapRow(row);
  assert.deepEqual([h.reads(), h.moves], [[], []]);
});

// ---------- F. unsaved owner work ----------
test('a form or a write in progress is asked before an alert may leave it', () => {
  for (const from of ['push', 'inbox']) {
    const h = app();
    const { holdEdits } = h.load('utils/unsavedEdits');
    const asked = [];
    const release = [holdEdits(leave => asked.push(['details', leave]), 'ownerReviews'), holdEdits(leave => asked.push(['schedule', leave]), 'ownerReviews')];
    const go = () => (from === 'push' ? h.tap(withReview.push) : h.tapRow(withReview.row));
    return Promise.resolve(go()).then(() => {
      assert.deepEqual([h.moves.length, asked.map(([name]) => name)], [0, ['schedule']], from);
      asked[0][1]();
      assert.deepEqual([h.moves.length, asked.length], [0, 2], 'the form below it is asked too');
      release.forEach(off => off());
      asked[1][1]();
      assert.equal(h.moves.length, 1);
    });
  }
});

test('an open customer review form is asked too, a customer profile form is not', () => {
  const h = app({ user: withRoles(multiRole.ownerCustomer) });
  const { holdEdits } = h.load('utils/unsavedEdits');
  const asked = [];
  holdEdits(() => asked.push('profile'));
  const off = holdEdits(leave => { asked.push('review'); off(); leave(); }, 'review');
  h.tap(aggregate.push);
  assert.deepEqual([asked, h.moves.length], [['review'], 1]);
  // From the customer side the question comes before the owner side is opened at all.
  const away = app({ user: withRoles(multiRole.ownerCustomer), home: 'Customer' });
  let answer;
  const release = away.load('utils/unsavedEdits').holdEdits(leave => { answer = leave; }, 'review');
  away.tap(aggregate.push);
  away.events.state();
  assert.deepEqual(away.moves, []);
  release();
  answer();
  assert.deepEqual(away.moves, [['Owner']]);
});

test('real owner forms ask before an alert discards typed work and close when the owner agrees', async () => {
  const services = { getServices: async () => ({ services: [], totalPages: 1 }), getCategories: async () => [{ _id: 'c1', name: 'Hair' }] };
  const left = [];
  const type = (tree, pattern, value) => all(tree, 'TextInput').find(n => pattern.test(n.props.placeholder)).props.onChangeText(value);
  const forms = {
    'screens/Owner/Profile/OwnerServicesScreen': { props: { navigation: {} }, prepare: tree => pressText(tree, 'Add service').props.onPress(), write: /./,
      gone: tree => all(tree, 'TextInput').length === 0 },
    'screens/Owner/BreakPolicyPanel': { props: { token: 'tokA', onClose: () => left.push('back') }, write: /per barber per day/, gone: () => left.includes('back') },
    'screens/Owner/Staff/AddBarberModal': { props: { route: { params: { scope: { ownerId: ids.owner, branchId: A } } } }, write: /^\+92/, gone: () => left.includes('back') },
  };
  for (const [name, form] of Object.entries(forms)) {
    left.length = 0;
    const h = app({ reply: { salons: ownerSalons.one }, goBack: () => left.push('back'),
      mocks: { 'services/ownerService': { __esModule: true, default: services } } });
    await h.salons.getState().load();
    const { askToLeave } = h.load('utils/unsavedEdits');
    const Screen = h.load(name).default;
    const view = ui.deepView(Screen, form.props, h.mount);
    const draw = async () => { let tree; for (let i = 0; i < 6; i++) { tree = view.render(); await tick(); } return tree; };
    let tree = await draw();
    if (form.prepare) { form.prepare(tree); tree = await draw(); }
    type(tree, form.write, '45');
    await draw();
    askToLeave(() => left.push('opened'), 'ownerReviews');
    assert.deepEqual([left, h.alerts.at(-1)?.[0]], [[], 'Your changes are not saved'], name);
    h.answer('Discard and open');
    tree = await draw();
    assert.ok(left.includes('opened') && form.gone(tree), name);
    view.unmount();
    askToLeave(() => left.push('free'), 'ownerReviews');
    assert.equal(left.at(-1), 'free', name + ' stops asking once it is closed');
  }
});

test('the shared owner hold asks only about real work and closes an untouched form', () => {
  const h = app();
  const { askToLeave } = h.load('utils/unsavedEdits');
  const useSalonForm = h.load('hooks/useSalonForm').default;
  const run = props => {
    const log = [];
    const view = h.mount(() => useSalonForm({ close: () => log.push('closed'), ...props }));
    view.render();
    h.alerts.length = 0;
    askToLeave(() => log.push('left'), 'ownerReviews');
    return { log, view, shown: h.alerts.at(-1) };
  };
  const idle = run({ open: false });
  assert.deepEqual([idle.log, idle.shown], [['left'], undefined]);
  idle.view.unmount();
  const untouched = run({ open: true, dirty: false });
  assert.deepEqual([untouched.log, untouched.shown], [['closed', 'left'], undefined]);
  untouched.view.unmount();
  const busy = run({ open: true, dirty: true, busy: true });
  assert.deepEqual([busy.log, busy.shown[0]], [[], 'Your last change is still being saved']);
  busy.view.unmount();
  const dirty = run({ open: true, dirty: true });
  assert.deepEqual([dirty.log, dirty.shown[0]], [[], 'Your changes are not saved']);
  dirty.shown[2].find(button => button.text === 'Discard and open').onPress();
  assert.deepEqual(dirty.log, ['closed', 'left']);
  dirty.view.unmount();
});

// ---------- G. the ordinary reviews screen ----------
test('without an alert the reviews screen keeps its salons, ratings, paging, refresh, empty and error states', async () => {
  for (const flag of [false, true]) {
    const h = app({ flag, reply: { reviews: pagesOf(3) } });
    let tree = await h.screen();
    assert.match(text(tree), /Select a salon to read its feedback/);
    assert.deepEqual([chosen(tree), h.asked()], [[], []], 'the first of several salons is never assumed');
    tree = await h.salon('Clifton Grooming Lounge');
    assert.deepEqual([chosen(tree), cards(tree).length, pageNo(tree), h.asked(B)], [['Clifton Grooming Lounge'], 10, '1', [1]]);
    assert.match(text(tree), /Customer feedback/);
    assert.equal(pageNo(await h.press('Next')), '2');
    all(await h.screen(1), 'FlatList')[0].props.onRefresh();
    await h.screen();
    assert.deepEqual(h.asked(), [1, 2, 2]);
    assert.deepEqual([banner(tree), marked(tree), h.reads()], [false, [], []]);
    h.answers.reviews = offline;
    tree = await h.salon('Gulshan Cuts');
    assert.match(text(tree), /Couldn't load reviews/);
    h.answers.reviews = ownerReviews([]);
    tree = await h.press('Try again');
    assert.match(text(all(tree, 'FlatList')[0].props.ListEmptyComponent), /No reviews found/);
  }
  const one = app({ reply: { salons: ownerSalons.one } });
  assert.deepEqual([cards(await one.screen()).length, one.asked(A)], [10, [1]], 'a single salon opens by itself');
});
