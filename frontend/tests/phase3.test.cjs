// Audit corrections for Barber, Owner and sign-up screens (Phase 3):
// real load errors instead of empty states, the selected salon, saves that are honest, one OTP request.
const test = require('node:test');
const assert = require('node:assert/strict');
const ui = require('./support/ui.cjs');
const { toastOf } = require('./support/ui.cjs');

const { loader, tick, deferred, expand, all, text, pressText, labelled, icon, native, hookRuntime, settle, session, zustand, base } = ui;

const id = n => String(n).repeat(24).slice(0, 24);
const noop = () => null;

// Mounts a screen with its collaborators replaced.
function screen(name, mocks, props = {}) {
  const { react, mount } = hookRuntime();
  const alerts = [];
  const load = loader({
    ...base, react,
    'react-native': { ...native, Alert: { alert: (...args) => alerts.push(args) }, BackHandler: {}, Linking: {},
      useWindowDimensions: () => ({ width: 360, height: 720, fontScale: 1 }) },
    '@react-navigation/native': { useNavigation: () => props.navigation, useIsFocused: () => true },
    ...mocks,
  });
  const view = mount(load(name).default, props);
  // Small presentational components of the screens are read in place.
  const pure = ['Feedback', 'AppointmentCard', 'StatusPill', 'StatusChip', 'SectionHeader', 'LoadingState', 'EmptyState', 'ErrorState', 'InfoRow', 'Stat', 'ErrorText'];
  return { view, alerts, load, tree: async () => expand(await settle(view), pure), close: () => view.unmount() };
}

const reading = async fn => {
  const warn = console.log;
  console.log = () => {};
  try { return await fn(); } finally { console.log = warn; }
};

// ---------- Barber: dashboard and appointment lists ----------
const barberStore = over => {
  const calls = [];
  const state = {
    appointments: [], stats: { total: 0, completed: 0, earnings: 0, weekly: [] },
    dashboardLoading: false, dashboardError: '', dashboardLoaded: false,
    fetchDashboard: () => { calls.push('dashboard'); return Promise.resolve(); },
    fetchDailyTimeline: () => Promise.resolve(), fetchActiveBreak: () => Promise.resolve(), setAvailable() {},
    dailyTimeline: null, timelineLoading: false, timelineError: null, activeBreak: null,
    incomingBookingRequest: null, clearIncomingBookingRequest() {}, ...over,
  };
  return { calls, state, hook: Object.assign(() => state, { getState: () => state }) };
};
const dashboardScreen = (over, props = { navigation: { navigate() {} } }) => {
  const store = barberStore(over);
  const h = screen('screens/Barber/BarberDashboardScreen', {
    'store/useAuthStore': { __esModule: true, default: () => ({ user: { name: 'Bilal Khan' } }) },
    'store/useBarberStore': { __esModule: true, default: store.hook },
    'components/Barber/TodayAppointmentCard': { __esModule: true, default: function Card() { return null; } },
    'components/Barber/BarberHeader': { __esModule: true, default: function Header() { return null; } },
    'components/Barber/BreakModal': { __esModule: true, default: function Break() { return null; } },
  }, props);
  return { ...h, store };
};

test('a dashboard that failed to load says so and offers a retry, instead of an empty day with Rs 0', async () => {
  const h = dashboardScreen({ dashboardError: 'Server is down' });
  const tree = await h.tree();
  const words = text(tree);
  assert.match(words, /Server is down/);
  assert.doesNotMatch(words, /No appointments today|Rs 0|0 appointments/);
  const before = h.store.calls.length;
  pressText(tree, 'Try again').props.onPress();
  assert.equal(h.store.calls.length, before + 1);
  h.close();
});

test('a failed refresh keeps the appointments already shown and says it did not refresh', async () => {
  const appointment = { _id: id(1), startTime: '2026-12-19T10:00:00Z', status: 'CONFIRMED' };
  const h = dashboardScreen({ dashboardError: 'Offline', dashboardLoaded: true, appointments: [appointment],
    stats: { total: 1, completed: 0, earnings: 0, weekly: [] } });
  const words = text(await h.tree());
  assert.match(words, /Not refreshed: Offline/);
  assert.match(words, /1 appointment today/);
  h.close();
});

test('a dashboard that loaded and is empty still reads as an empty day', async () => {
  const h = dashboardScreen({ dashboardLoaded: true });
  assert.match(text(await h.tree()), /No appointments today/);
  h.close();
});

const listStore = over => {
  const calls = [];
  const state = { appointments: [], loading: false, actionId: null, error: '', loaded: false,
    fetchAppointments: () => { calls.push('list'); return Promise.resolve(); }, ...over };
  return { calls, hook: Object.assign(() => state, { getState: () => state }) };
};
const listScreen = over => {
  const store = listStore(over);
  const h = screen('screens/Barber/BarberAppointmentsScreen', {
    'store/useBarberAppointmentsStore': { __esModule: true, default: store.hook },
    'components/Barber/BarberHeader': { __esModule: true, default: function Header() { return null; } },
    'components/Barber/RiskBadge': { __esModule: true, default: function Badge() { return null; } },
  }, { navigation: { navigate() {} } });
  return { ...h, store };
};

test('an appointment list that failed to load says so, instead of "No upcoming appointments"', async () => {
  const h = listScreen({ error: 'Could not reach the server' });
  const tree = await h.tree();
  const words = text(tree);
  assert.match(words, /Could not reach the server/);
  assert.doesNotMatch(words, /No upcoming appointments|Upcoming \(0\)|Completed \(0\)/);
  const before = h.store.calls.length;
  pressText(tree, 'Try again').props.onPress();
  assert.equal(h.store.calls.length, before + 1);
  h.close();
});

test('a loaded empty list is still an empty list', async () => {
  const h = listScreen({ loaded: true });
  assert.match(text(await h.tree()), /No upcoming appointments/);
  h.close();
});

function barberStores() {
  const { store: auth, sign } = session();
  const sessionMock = { __esModule: true, default: auth };
  const reads = [];
  const service = {
    getTodayAppointments: () => { const read = deferred(); reads.push(read); return read.promise; },
    getUpcomingBookings: () => { const read = deferred(); reads.push(read); return read.promise; },
    getCompletedBookings: () => { const read = deferred(); reads.push(read); return read.promise; },
  };
  const load = loader({ ...base, zustand, 'store/useAuthStore': sessionMock, 'services/BarberService': { __esModule: true, default: service } });
  return { sign, reads, barber: load('store/useBarberStore').default, list: load('store/useBarberAppointmentsStore').default };
}

test('the dashboard store keeps a load error until the next success, and never across accounts', async () => {
  const h = barberStores();
  const failed = h.barber.getState().fetchDashboard();
  h.reads[0].reject(Object.assign(new Error('x'), { response: { data: { message: 'Server is down' } } }));
  assert.equal((await failed).success, false);
  assert.equal(h.barber.getState().dashboardError, 'Server is down');
  assert.equal(h.barber.getState().dashboardLoaded, false);
  const again = h.barber.getState().fetchDashboard();
  h.reads[1].resolve({ data: { date: '2026-12-19', appointments: [] } });
  await again;
  assert.equal(h.barber.getState().dashboardError, '');
  assert.equal(h.barber.getState().dashboardLoaded, true);
  const last = h.barber.getState().fetchDashboard();
  h.reads[2].reject(new Error('Offline'));
  await last;
  assert.equal(h.barber.getState().dashboardError, 'Offline');
  h.sign({ user: { _id: 'B' } });
  assert.equal(h.barber.getState().dashboardError, '');
  assert.equal(h.barber.getState().dashboardLoaded, false);
});

test('an older dashboard failure never marks a newer, successful read as failed', async () => {
  const h = barberStores();
  const first = h.barber.getState().fetchDashboard();
  const second = h.barber.getState().fetchDashboard();
  h.reads[1].resolve({ data: { date: '2026-12-19', appointments: [] } });
  await second;
  h.reads[0].reject(new Error('Too late'));
  await first;
  assert.equal(h.barber.getState().dashboardError, '');
  assert.equal(h.barber.getState().dashboardLoaded, true);
});

test('the appointment list store records a failure and clears it on success or another account', async () => {
  const h = barberStores();
  const failed = h.list.getState().fetchAppointments();
  h.reads[0].reject(Object.assign(new Error('x'), { response: { data: { message: 'List is down' } } }));
  h.reads[1].resolve({ data: [] });
  await failed;
  assert.equal(h.list.getState().error, 'List is down');
  assert.equal(h.list.getState().loaded, false);
  const again = h.list.getState().fetchAppointments();
  h.reads[2].resolve({ data: [] });
  h.reads[3].resolve({ data: [] });
  await again;
  assert.equal(h.list.getState().error, '');
  assert.equal(h.list.getState().loaded, true);
  h.sign({ user: { _id: 'B' } });
  assert.equal(h.list.getState().loaded, false);
});

// ---------- Owner: the Hub ----------
const salons = [{ _id: id(1), name: 'Gulshan Cuts' }, { _id: id(2), name: 'Clifton Studio' }];
const hubState = over => ({
  schedule: [], reviews: [], scheduleLoading: false, reviewsLoading: false, scheduleConfigured: false,
  reviewsConfigured: true, reviewSalon: 'Gulshan Cuts', scheduleError: null, reviewsError: null, refreshing: false,
  refresh() {}, retrySchedule() {}, retryReviews() {},
  salons, activeId: id(1), activeName: 'Gulshan Cuts', salonsLoading: false, salonsError: '', selectSalon() {}, reloadSalons() {},
  ...over,
});
const hubScreen = over => screen('screens/Owner/OwnerHubScreen', {
  'store/useAuthStore': { __esModule: true, default: select => select({ user: { name: 'Hamza' } }) },
  'screens/Owner/Hub/useOwnerHub': { __esModule: true, default: () => hubState(over) },
  'components/Owner/SalonSwitcher': { __esModule: true, default: function SalonSwitcher() { return null; } },
}, { navigation: { navigate() {} } });

test('the hub names the salon the owner has selected, not "Your Salon"', async () => {
  const h = hubScreen({ activeId: id(2), activeName: 'Clifton Studio' });
  const words = text(await h.tree());
  assert.match(words, /Clifton Studio/);
  assert.doesNotMatch(words, /Your Salon/);
  h.close();
});

test('with several salons the name opens a chooser; with one it is plain text', async () => {
  let h = hubScreen();
  let tree = await h.tree();
  const pill = labelled(tree, /Change salon/);
  assert.ok(pill, 'the salon name is a button');
  pill.props.onPress();
  tree = await h.tree();
  assert.equal(all(tree, 'SalonSwitcher')[0].props.visible, true);
  h.close();
  h = hubScreen({ salons: [salons[0]] });
  assert.equal(labelled(await h.tree(), /Change salon/), undefined);
  h.close();
});

test('with several salons and none chosen the hub asks for one', async () => {
  const h = hubScreen({ activeId: '', activeName: '' });
  assert.match(text(await h.tree()), /Choose a salon/);
  h.close();
});

test('the hub has no button that does nothing', async () => {
  const h = hubScreen();
  const tree = await h.tree();
  assert.equal(icon(tree, 'menu-outline').length, 0, 'the menu icon had no destination');
  assert.equal(text(tree).match(/View all/g)?.length, 1, 'only the reviews list has a View all');
  assert.doesNotMatch(text(tree), /endpoint/i);
  h.close();
});

test('today\'s bookings are not tappable while they cannot open anything', async () => {
  const h = hubScreen({ scheduleConfigured: true, schedule: [{ _id: id(3), startTime: '2026-12-19T10:00:00Z', status: 'CONFIRMED',
    customer: { name: 'Sara' }, services: [{ name: 'Haircut' }] }] });
  const tree = await h.tree();
  const card = all(tree, 'Pressable').find(n => /Sara/.test(text(n)));
  assert.equal(card, undefined);
  assert.match(text(tree), /Sara/);
  h.close();
});

test('the hub hook ignores a schedule answer for another account', async () => {
  const { store: auth, sign } = session();
  const { react, mount } = hookRuntime();
  const reads = [];
  const load = loader({ ...base, react,
    'store/useAuthStore': { __esModule: true, default: auth },
    'hooks/useReviewPage': { __esModule: true, default: () => ({ reviews: [], reload: async () => {} }),
      useReviewSalon: () => ({ salons, branchId: id(1), loading: false, error: '', select() {}, load() {} }) },
    'services/ownerService': { __esModule: true, default: { getTodaySchedule: () => { const read = deferred(); reads.push(read); return read.promise; } } } });
  const useOwnerHub = load('screens/Owner/Hub/useOwnerHub').default;
  let result;
  const view = mount(() => { result = useOwnerHub(); return null; });
  await settle(view, 2);
  sign({ user: { _id: 'B' } });
  reads[0].resolve({ configured: true, data: [{ _id: 'secret' }] });
  await settle(view, 3);
  assert.deepEqual(result.schedule, []);
  reads[1].resolve({ configured: true, data: [{ _id: 'mine' }] });
  await settle(view, 3);
  assert.deepEqual(result.schedule.map(row => row._id), ['mine']);
  view.unmount();
});

// ---------- Owner: salon information, store hours ----------
const info = over => ({ detail: { businessPhone: '03001234567', description: 'Classic cuts', salonType: 'MEN', amenities: ['WiFi'],
  coverPhoto: null, gallery: [] }, hours: null, notSet: false, loading: false, error: '', reload() {}, ...over });
const monday = { dayOfWeek: 'MONDAY', openTime: '10:00', closeTime: '20:00', isClosed: false };

const hoursScreen = over => screen('screens/Owner/Hub/OwnerStoreHoursScreen', {
  'hooks/useOwnerSalonInfo': { __esModule: true, default: () => info(over) },
  'hooks/useReviewPage': { useReviewSalon: () => ({ salons, branchId: id(1), loading: false, error: '', select() {}, load() {} }) },
  'components/Owner/SalonSwitcher': { __esModule: true, default: function SalonSwitcher() { return null; } },
}, { navigation: { goBack() {} } });

test('store hours show what the salon really has, and offer nothing that cannot be saved', async () => {
  const h = hoursScreen({ hours: [monday, { dayOfWeek: 'TUESDAY', isClosed: true }] });
  const tree = await h.tree();
  const words = text(tree);
  assert.match(words, /Monday.*10:00 to 20:00/);
  assert.match(words, /Tuesday.*Closed/);
  assert.match(words, /Wednesday.*Not set/);
  assert.equal(all(tree, 'Switch').length + all(tree, 'TextInput').length, 0);
  assert.equal(pressText(tree, 'Save Store Hours'), undefined);
  assert.doesNotMatch(words, /Not connected|backend/i);
  h.close();
});

test('store hours say when none are set, and offer a retry when they cannot be read', async () => {
  let h = hoursScreen({ notSet: true });
  assert.match(text(await h.tree()), /hours have not been set/i);
  h.close();
  const calls = [];
  h = hoursScreen({ error: 'Offline', reload: () => calls.push('again') });
  const tree = await h.tree();
  assert.match(text(tree), /Offline/);
  pressText(tree, 'Try again').props.onPress();
  assert.deepEqual(calls, ['again']);
  h.close();
});

function salonInfo(storeSalons = salons) {
  const { store: auth, sign } = session();
  const { react, mount } = hookRuntime();
  const calls = [];
  const replies = {};
  const service = {
    getSalonDetails: (branch) => { calls.push(['details', branch]); const read = deferred(); (replies.details ||= []).push(read); return read.promise; },
    getSalonOpeningHours: (branch) => { calls.push(['hours', branch]); const read = deferred(); (replies.hours ||= []).push(read); return read.promise; },
  };
  const load = loader({ ...base, react, 'store/useAuthStore': { __esModule: true, default: auth },
    'services/salonService': { __esModule: true, default: service } });
  const useOwnerSalonInfo = load('hooks/useOwnerSalonInfo').default;
  let result;
  let branch = id(1);
  const view = mount(() => { result = useOwnerSalonInfo(branch); return null; });
  return { calls, replies, sign, view, get: () => result, setBranch: next => { branch = next; } };
}

test('salon information is read for the selected salon and a late answer for the previous salon is dropped', async () => {
  const h = salonInfo();
  await settle(h.view, 2);
  assert.deepEqual(h.calls.map(c => c.join(':')), [`details:${id(1)}`, `hours:${id(1)}`]);
  h.setBranch(id(2));
  await settle(h.view, 2);
  h.replies.details[1].resolve({ name: 'Clifton Studio', businessPhone: '0302' });
  h.replies.hours[1].resolve({ openingHours: [monday] });
  await settle(h.view, 3);
  h.replies.details[0].resolve({ name: 'Gulshan Cuts' });
  h.replies.hours[0].resolve({ openingHours: [] });
  await settle(h.view, 3);
  assert.equal(h.get().detail.name, 'Clifton Studio');
  assert.deepEqual(h.get().hours, [monday]);
  h.view.unmount();
});

test('hours that are not configured are reported as not set, not as an error', async () => {
  const h = salonInfo();
  await settle(h.view, 2);
  h.replies.details[0].resolve({ name: 'Gulshan Cuts' });
  h.replies.hours[0].reject(Object.assign(new Error('Opening hours are not configured'), { response: { status: 404, data: {} } }));
  await settle(h.view, 3);
  assert.equal(h.get().notSet, true);
  assert.equal(h.get().error, '');
  h.view.unmount();
});

test('another account never sees the previous salon information', async () => {
  const h = salonInfo();
  await settle(h.view, 2);
  h.sign({ user: { _id: 'B' } });
  h.replies.details[0].resolve({ name: 'Gulshan Cuts' });
  h.replies.hours[0].resolve({ openingHours: [monday] });
  await settle(h.view, 3);
  assert.equal(h.get().detail, null);
  h.view.unmount();
});

const profileScreen = (over = {}) => {
  const calls = [];
  const h = screen('screens/Owner/OwnerProfileScreen', {
    'store/useAuthStore': { __esModule: true, default: () => ({ user: { _id: 'A', name: 'Hamza', phone: '03111111111' }, token: 'tok',
      logout: () => calls.push('logout') }) },
    'hooks/useOwnerSalonInfo': { __esModule: true, default: () => info(over.info) },
    'hooks/useReviewPage': { useReviewSalon: () => ({ salons, branchId: id(1), loading: false, error: '', select() {}, load() {} }) },
    'screens/Owner/BreakPolicyPanel': { __esModule: true, default: noop },
    'components/Owner/SalonSwitcher': { __esModule: true, default: function SalonSwitcher() { return null; } },
    'components/Owner/BarberModeCard': { __esModule: true, default: function BarberModeCard() { return null; } },
    'utils/featureFlags': { supports: () => false },
  }, { navigation: { navigate() {} } });
  return { ...h, calls };
};

test('the owner profile shows the selected salon\'s own details', async () => {
  const h = profileScreen();
  const words = text(await h.tree());
  assert.match(words, /Gulshan Cuts/);
  assert.match(words, /03001234567/);
  assert.match(words, /Classic cuts/);
  assert.match(words, /WiFi/);
  assert.doesNotMatch(words, /Your Salon|Add your salon address|Add contact number|03111111111/);
  h.close();
});

test('the owner profile has no editing controls that only say "not available yet"', async () => {
  const h = profileScreen();
  const tree = await h.tree();
  for (const name of ['pencil', 'camera', 'add']) assert.equal(icon(tree, name).length, 0, name);
  assert.equal(icon(tree, 'menu-outline').length, 0);
  assert.doesNotMatch(text(tree), /Edit hours/);
  h.close();
});

test('signing out asks first and only signs out after the owner agrees', async () => {
  const h = profileScreen();
  const tree = await h.tree();
  const logout = all(tree, 'Pressable').find(n => /Logout/.test(text(n)));
  logout.props.onPress();
  assert.deepEqual(h.calls, []);
  const [title, , buttons] = h.alerts.at(-1);
  assert.match(title, /Sign out/);
  assert.deepEqual(buttons.map(b => b.text), ['Cancel', 'Sign out']);
  buttons[1].onPress();
  assert.deepEqual(h.calls, ['logout']);
  h.close();
});

// ---------- Owner: analytics ----------
function analytics(over = {}) {
  const { store: auth, sign } = session();
  const { react, mount } = hookRuntime();
  const asked = [];
  const reads = [];
  const salonState = { salons, branchId: id(2), loading: false, error: '', select() {}, load() {}, ...over };
  const stats = n => ({ summary: { totalRevenue: n, totalAppointments: 1, completedAppointments: 1 }, rating: { average: 4 },
    revenueTrend: [], peakHours: [], topBarbers: [] });
  const load = loader({ ...base, react, 'store/useAuthStore': { __esModule: true, default: auth },
    'hooks/useReviewPage': { useReviewSalon: () => salonState },
    'services/statisticsService': { __esModule: true, getErrorMessage: (e, fallback) => e?.message || fallback,
      default: { getSalonStatistics: (token, branch, period) => { asked.push([branch, period]); const read = deferred(); reads.push(read); return read.promise; },
        getOwnerSalons: async () => { asked.push(['salons']); return salons; } } },
    'screens/Owner/Hub/OwnerAnalyticsScreen': { __esModule: true, default: function Screen() { return null; } },
    'components/Owner/SalonSwitcher': { __esModule: true, default: function SalonSwitcher() { return null; } } });
  const view = mount(load('screens/Owner/Hub/OwnerAnalyticsContainer').default, { navigation: { goBack() {} }, route: {} });
  return { view, asked, reads, stats, sign, salonState, props: async () => (await settle(view, 3)).props };
}

test('analytics are read for the selected salon, not the first one', async () => {
  const h = analytics();
  await h.props();
  assert.deepEqual(h.asked, [[id(2), 'week']]);
  assert.equal(h.asked.some(c => c[0] === 'salons'), false);
  h.view.unmount();
});

test('analytics ask for a salon when several exist and none is chosen', async () => {
  const h = analytics({ branchId: '' });
  const props = await h.props();
  assert.deepEqual(h.asked, []);
  assert.match(props.error, /Choose a salon/);
  h.view.unmount();
});

test('a slow answer for an earlier period never replaces the period now shown', async () => {
  const h = analytics();
  let props = await h.props();
  props.onPeriodChange('month');
  props = await h.props();
  props.onPeriodChange('year');
  await h.props();
  assert.deepEqual(h.asked.map(c => c[1]), ['week', 'month', 'year']);
  h.reads[2].resolve(h.stats(300));
  props = await h.props();
  assert.equal(props.analytics.totalRevenue, 300);
  h.reads[1].resolve(h.stats(100));
  h.reads[0].resolve(h.stats(50));
  props = await h.props();
  assert.equal(props.analytics.totalRevenue, 300);
  assert.equal(props.selectedPeriod, 'year');
  h.view.unmount();
});

test('analytics of one account are never shown to the next', async () => {
  const h = analytics();
  await h.props();
  h.sign({ user: { _id: 'B' } });
  h.reads[0].resolve(h.stats(999));
  const props = await h.props();
  assert.equal(props.analytics, null);
  h.view.unmount();
});

// ---------- Sign-up ----------
function registration() {
  const { store: auth } = session();
  const sent = [];
  const logged = [];
  const navigated = [];
  const sending = [];
  const { react, mount } = hookRuntime();
  const alerts = [];
  const log = console.log;
  console.log = (...args) => logged.push(args.join(' '));
  const load = loader({ ...base, react,
    'react-native': { ...native, Alert: { alert: (...args) => alerts.push(args) } },
    'store/useAuthStore': { __esModule: true, default: () => ({ isLoading: false }) },
    'utils/validation': { __esModule: true, default: () => ({ isValid: true, errors: {} }) },
    'services/firebase': { firebaseAuth: {}, setConfirmation() {},
      signInWithPhoneNumber: (_, phone) => { sent.push(phone); const read = deferred(); sending.push(read); return read.promise; } } });
  const view = mount(load('screens/Auth/RegistrationScreen').default, { navigation: { navigate: (...args) => navigated.push(args), goBack() {} } });
  return { load, view, sent, logged, navigated, sending, alerts, restore: () => { console.log = log; view.unmount(); } };
}
const submit = tree => all(tree, 'Pressable').find(n => /Create Account|Sending code/.test(text(n)));

test('tapping Create Account twice sends one verification code', async () => {
  const h = registration();
  try {
    let tree = await settle(h.view, 2);
    // The form is filled by the (mocked) validator, so the phone comes from the field's default.
    submit(tree).props.onPress();
    submit(tree).props.onPress();
    await tick();
    assert.equal(h.sent.length, 1);
    tree = await settle(h.view, 2);
    assert.equal(submit(tree).props.disabled, true);
    assert.match(text(submit(tree)), /Sending code/);
    h.sending[0].resolve({});
    await settle(h.view, 3);
    assert.equal(h.navigated.at(-1)[0], 'Verification');
  } finally { h.restore(); }
});

test('the button works again after the code could not be sent', async () => {
  const h = registration();
  try {
    let tree = await settle(h.view, 2);
    submit(tree).props.onPress();
    await tick();
    h.sending[0].reject(new Error('Too many requests'));
    tree = await settle(h.view, 4);
    assert.equal(submit(tree).props.disabled, false);
    assert.equal(toastOf(h.load), 'Too many requests');
  } finally { h.restore(); }
});

test('the phone number is never written to the log', async () => {
  const h = registration();
  try {
    const tree = await settle(h.view, 2);
    all(tree, 'TextInput').find(n => /phone/i.test(n.props.placeholder || '') || n.props.keyboardType === 'phone-pad')?.props.onChangeText?.('03001234567');
    const again = await settle(h.view, 2);
    submit(again).props.onPress();
    await tick();
    h.sending[0].reject(new Error('x'));
    await settle(h.view, 3);
    assert.equal(h.logged.some(line => /\+92|0300|3001234567/.test(line)), false, h.logged.join('\n'));
  } finally { h.restore(); }
});

test('a lost verification session sends the person back to request a new code', async () => {
  const { react, mount } = hookRuntime();
  const alerts = [], back = [];
  const load = loader({ ...base, react, 'react-native': { ...native, Alert: { alert: (...args) => alerts.push(args) } },
    'store/useAuthStore': { __esModule: true, default: () => ({ registerWithOtp: async () => ({ success: true }), isLoading: false }) },
    'services/firebase': { getConfirmation: () => null, clearConfirmation() {} } });
  const view = mount(load('screens/Auth/VerificationScreen').default,
    { route: { params: { registrationData: { phone: '+923001234567' } } }, navigation: { goBack: () => back.push('back') } });
  let tree = await settle(view, 2);
  all(tree, 'TextInput')[0].props.onChangeText('123456');
  tree = await settle(view, 2);
  const verify = all(tree, 'Pressable').find(n => /Verify/.test(text(n)));
  await reading(async () => { await verify.props.onPress(); });
  assert.match(alerts.at(-1)[1], /new code/i);
  assert.doesNotMatch(alerts.at(-1)[1], /undefined|null|confirm/i);
  alerts.at(-1)[2][0].onPress();
  assert.deepEqual(back, ['back']);
  view.unmount();
});

test('a confirmed visit past its start time is labelled Overdue, a future one is not', async () => {
  const row = (_id, minutes, over = {}) => ({ _id, status: 'CONFIRMED', startTime: new Date(Date.now() + minutes * 60000).toISOString(),
    durationMinutes: 30, customer: { name: 'Ali' }, service: { name: 'Cut' }, services: [{ name: 'Cut' }], price: 500, ...over });
  const h = listScreen({ loaded: true, appointments: [row('late', -90), row('soon', 90), row('going', -90, { status: 'IN_PROGRESS' })] });
  const words = text(await h.tree());
  assert.equal((words.match(/Overdue/g) || []).length, 1);
  assert.match(words, /closed as a no-show after 3 hours/);
  const { isOverdue } = h.load('screens/Barber/BarberAppointmentsScreen');
  assert.equal(isOverdue({ status: 'CONFIRMED', startTime: new Date(Date.now() - 1000).toISOString() }), true);
  assert.equal(isOverdue({ status: 'CONFIRMED', startTime: 'not a date' }), false);
  h.close();
});

test('the dashboard says where the barber stands: working, on a break or off', async () => {
  const timeline = (over = {}) => ({ date: '2099-01-05', isWorkingDay: true, workingHours: { start: '09:00', end: '17:00' },
    totalBookings: 0, timeline: [{ time: '09:00', status: 'AVAILABLE' }], ...over });
  let h = dashboardScreen({ dashboardLoaded: true, dailyTimeline: timeline() });
  let words = text(await h.tree());
  assert.match(words, /Working 09:00 to 17:00/);
  assert.match(words, /Take a break/);
  h.close();

  h = dashboardScreen({ dashboardLoaded: true, dailyTimeline: timeline({ isWorkingDay: false, timeline: [] }) });
  words = text(await h.tree());
  assert.match(words, /Off today/);
  assert.doesNotMatch(words, /Take a break/);
  h.close();

  h = dashboardScreen({ dashboardLoaded: true, dailyTimeline: timeline({ isWorkingDay: false, isUnavailable: true,
    unavailabilityReason: 'Marked unavailable by salon owner', timeline: [] }) });
  assert.match(text(await h.tree()), /Unavailable: Marked unavailable by salon owner/);
  h.close();

  h = dashboardScreen({ dashboardLoaded: true, dailyTimeline: timeline(), activeBreak: { startTime: '00:00', endTime: '23:59', reason: 'Lunch' } });
  words = text(await h.tree());
  assert.match(words, /On break until 23:59/);
  assert.match(words, /Manage break/);
  h.close();
});

test('the dashboard keeps only today: no stat tiles, weekly chart or quick buttons', async () => {
  const h = dashboardScreen({ dashboardLoaded: true, stats: { total: 3, completed: 1, earnings: 900, weekly: [{ day: 'Mon', count: 2 }] } });
  const words = text(await h.tree());
  assert.doesNotMatch(words, /Earnings|This week|View stats|Completed/);
  h.close();
});

test('the menu lists the screens that left the dashboard and opens them', async () => {
  const go = [];
  const closed = [];
  const h = screen('components/Barber/BarberMenu', { '@expo/vector-icons': { Ionicons: 'Icon' } },
    { visible: true, onClose: () => closed.push(1), navigation: { navigate: route => go.push(route) } });
  const tree = await h.tree();
  const words = text(tree);
  for (const label of ['All appointments', 'Weekly hours', 'Statistics', 'Reviews', 'Inbox', 'Notifications']) {
    assert.match(words, new RegExp(label));
  }
  labelled(tree, /^Statistics\./).props.onPress();
  assert.deepEqual(go, ['BarberStatistics']);
  assert.equal(closed.length, 1);
  h.close();
});

test('the barber sees the availability switch but cannot change it', async () => {
  for (const [isAvailable, words] of [[true, /Available for bookings/], [false, /Not taking bookings/]]) {
    const h = dashboardScreen({ dashboardLoaded: true, barberProfile: { isAvailable }, fetchMyProfile: () => Promise.resolve() });
    const tree = await h.tree();
    assert.match(text(tree), words);
    assert.match(text(tree), /Only your salon owner can change this/);
    const toggle = all(tree, 'Switch')[0];
    assert.equal(toggle.props.disabled, true);
    assert.equal(toggle.props.value, isAvailable);
    assert.equal(toggle.props.onValueChange, undefined);
    h.close();
  }
  const unknown = dashboardScreen({ dashboardLoaded: true, barberProfile: null });
  assert.equal(all(await unknown.tree(), 'Switch').length, 0, 'no switch before the profile is known');
  unknown.close();
});
