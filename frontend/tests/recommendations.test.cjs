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

// ---------- P4-36 customer recommendations ----------
const B1 = '1'.repeat(24), B2 = '2'.repeat(24), B3 = '3'.repeat(24), B4 = '4'.repeat(24);
const SAL = 'a'.repeat(24), SAL2 = 'b'.repeat(24), SV = 'c'.repeat(24);
const ok = data => ({ data: { success: true, data } });
const barber = (barberId, availability, over = {}) => ({ barberId, name: 'Barber ' + barberId[0], profilePhoto: null,
  specialties: ['Fade'], salon: { salonId: SAL, name: 'Style Hub' }, avgRating: 4.8, ratingCount: 25, matchScore: 78.5,
  whyRecommended: 'Recommended because it is rated 4.8/5 by 25 customers.', availability, ...over });
const payload = (over = {}) => ({
  meta: { isColdStart: false, strategy: 'PERSONALIZED_BOOKING_HISTORY', basedOnBookings: 6 },
  salons: [{ salonId: SAL, name: 'Style Hub', area: 'Gulshan', city: 'Karachi', avgRating: 4.6, ratingCount: 12, matchScore: 64.2,
    whyRecommended: 'Recommended because you have booked here 4 times.' }],
  barberGroups: {
    available: [barber(B1, { status: 'AVAILABLE', isBookable: true, bookingFlow: 'TIMER' }),
      barber(B2, { status: 'AVAILABLE', isBookable: true, bookingFlow: 'OFF_PEAK' })],
    onBreak: [barber(B3, { status: 'ON_BREAK', isBookable: false, backOn: '2099-01-05', backAt: '13:30', reason: 'Lunch' })],
    onLeave: [barber(B4, { status: 'ON_LEAVE', isBookable: true, backOn: '2099-01-08', backAt: null })],
  },
  barbers: [],
  services: [{ serviceId: SV, name: 'Skin fade', price: 1200, discountPercentage: 20, finalPrice: 960, durationMinutes: 45,
    salon: { salonId: SAL, name: 'Style Hub' }, matchScore: 71, whyRecommended: 'Recommended because you book it often.' }],
  ...over,
});
const view = data => loader({})('utils/recommendations').recommendationView(data);

test('groups keep the server order: available, on break, on leave', () => {
  const v = view(payload());
  assert.equal(v.title, 'Recommended for you');
  assert.deepEqual(v.groups.map(g => [g.title, g.items.map(i => i.barberId)]),
    [['Available', [B1, B2]], ['On break', [B3]], ['On leave', [B4]]]);
  assert.equal(v.groups[0].items[0].match, '79% match');
  assert.equal(v.groups[0].items[0].rating, '4.8 (25 reviews)');
});

test('availability wording and booking follow the server', () => {
  const [available, onBreak, onLeave] = view(payload()).groups;
  assert.deepEqual([available.items[0].label, available.items[0].bookable], ['Available', true]);
  assert.equal(available.items[1].label, 'Off-peak · barber confirms later');
  assert.deepEqual([onBreak.items[0].label, onBreak.items[0].bookable, onBreak.items[0].canRemind], ['On break · back at 13:30', false, true]);
  assert.deepEqual([onLeave.items[0].label, onLeave.items[0].bookable], ['On leave · Back 2099-01-08 · Book ahead', true]);
  const { barberStatus } = loader({})('utils/recommendations');
  assert.deepEqual(barberStatus('onLeave', { isBookable: false }), { bookable: false, canRemind: false, label: 'On leave · Return date not set' });
  assert.equal(barberStatus('available', { isBookable: false }).bookable, false);
  // A break reason is never part of what is shown.
  assert.doesNotMatch(JSON.stringify(view(payload()).groups[1]), /Lunch/);
});

test('a new customer sees "Top rated", never a claim about distance', () => {
  const v = view(payload({ meta: { isColdStart: true, strategy: 'COLD_START_TOP_RATED_AND_POPULAR', basedOnBookings: 0 } }));
  assert.equal(v.title, 'Top rated');
  assert.doesNotMatch(v.title + v.subtitle, /near/i);
});

test('services show the base price, not the unapplied discount', () => {
  const [service] = view(payload()).services;
  assert.equal(service.price, 1200);
  assert.ok(!('finalPrice' in service) && !('discountPercentage' in service));
  assert.equal(service.duration, 45);
});

test('bad rows, bad scores and empty answers are dropped', () => {
  const v = view(payload({ barberGroups: { available: [barber('x', {}), barber(B1, {}, { matchScore: 140 }), barber(B1, {})],
    onBreak: [barber(B1, {})], onLeave: null }, services: [{ serviceId: SV, name: 'X', price: 'free', salon: { salonId: SAL } }],
  salons: [{ salonId: SAL2 }] }));
  assert.deepEqual(v.groups.map(g => g.items.length), [1]);
  assert.equal(v.groups[0].items[0].match, '');
  assert.equal(v.services.length, 0);
  assert.equal(v.salons.length, 0);
  assert.equal(view(payload({ barberGroups: {}, services: [], salons: [] })), null);
  assert.equal(view({}), null);
  assert.equal(view(null), null);
});

function harness(get) {
  const { mount, react } = hookRuntime();
  const session = { token: 'tok', user: { _id: 'me' } };
  const auth = Object.assign(select => select(session), { getState: () => session });
  const calls = [], alerts = [];
  const api = { get: async (...args) => { calls.push(args); return get(...args); },
    post: async (...args) => { calls.push(args); return { data: { success: true, message: 'We will notify you.' } }; } };
  const load = loader({ react, 'react-native': { ...native, Modal: 'Modal', Image: 'Image', Alert: { alert: (...a) => alerts.push(a) } },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' }, '@expo/vector-icons': { Ionicons: 'Icon' },
    'services/api': { __esModule: true, default: api }, 'store/useAuthStore': { __esModule: true, default: auth } });
  return { mount, load, session, calls, alerts };
}

test('the request asks for a short list with the customer token', async () => {
  const h = harness(async () => ok(payload()));
  await h.load('services/salonService').default.getRecommendations('tok');
  assert.equal(h.calls[0][0], '/api/customer/me/recommendations');
  assert.deepEqual(h.calls[0][1].params, { limit: 6 });
  assert.equal(h.calls[0][1].headers.Authorization, 'Bearer tok');
});

function hookView(h, active = true) {
  const useRecommendations = h.load('hooks/useRecommendations').default;
  let out;
  const Probe = props => { out = useRecommendations(props.active); return null; };
  const v = h.mount(Probe, { active });
  return { render: async () => { await settle(v); return out; } };
}

test('recommendations load on focus and a failure only reports an error', async () => {
  const ok1 = harness(async () => ok(payload()));
  assert.equal((await hookView(ok1).render()).view.groups.length, 3);
  const bad = harness(async () => { throw new Error('offline'); });
  const r = await hookView(bad).render();
  assert.equal(r.view, null);
  assert.match(r.error, /could not be loaded/);
  const idle = harness(async () => ok(payload()));
  await hookView(idle, false).render();
  assert.equal(idle.calls.length, 0);
});

test('another account never sees the previous customer\'s rows', async () => {
  let release;
  const h = harness(() => new Promise(r => { release = r; }));
  const probe = hookView(h);
  await probe.render();
  h.session.user = { _id: 'someone-else' };
  release(ok(payload()));
  const r = await probe.render();
  assert.equal(r.view, null);
});

function panel(data) {
  const h = harness(async () => ok(data));
  const Panel = h.load('components/Customer/RecommendationsPanel').default;
  const opened = [];
  const result = { view: view(data), loading: false, error: '', reload() {} };
  const v = h.mount(Panel, { visible: true, result, onClose() {}, onOpenSalon: p => opened.push(p) });
  // The screen shows one kind of pick at a time; this picks the tab.
  const tab = async key => {
    nodes(await settle(v)).find(n => n.props?.options && n.props?.onChange).props.onChange(key);
    return settle(v);
  };
  return { h, v, opened, tab };
}

test('a bookable barber opens the salon with that barber; an unbookable one only opens the salon', async () => {
  const p = panel(payload());
  const tree = await p.tab('barbers');
  const card = name => pressables(tree).find(n => (n.props.accessibilityLabel || '').startsWith(name + ','));
  card('Barber 1').props.onPress();
  card('Barber 3').props.onPress();
  card('Barber 4').props.onPress();
  assert.deepEqual(p.opened, [{ branchId: SAL, preselectBarberId: B1 }, { branchId: SAL, preselectBarberId: undefined },
    { branchId: SAL, preselectBarberId: B4 }]);
});

test('a recommended service opens its salon with the service to preselect', async () => {
  const p = panel(payload());
  const tree = await p.tab('services');
  pressables(tree).find(n => (n.props.accessibilityLabel || '').startsWith('Skin fade')).props.onPress();
  assert.deepEqual(p.opened, [{ branchId: SAL, preselectServiceId: SV }]);
  assert.doesNotMatch(words(tree), /960/);
});

test('a barber on break offers the existing reminder once', async () => {
  const p = panel(payload());
  let tree = await p.tab('barbers');
  const remind = pressables(tree).find(n => words(n) === 'Remind me when back');
  remind.props.onPress(); remind.props.onPress();
  tree = await settle(p.v);
  const posts = p.h.calls.filter(c => typeof c[0] === 'string' && c[0].includes('break-reminder'));
  assert.equal(posts.length, 1);
  assert.equal(posts[0][0], `/api/customer/barbers/${B3}/break-reminder`);
  assert.match(toastOf(p.h.load), /when Barber 3 is back/);
});

test('the salon screen preselects a recommended service only if the salon offers it', () => {
  const source = fs.readFileSync(path.join(SRC, 'screens/Customer/Explore/SalonDetailsScreen.js'), 'utf8');
  assert.match(source, /activeServices\.find\(\(service\) => service\._id === preselectServiceId\)/);
  assert.match(source, /preselectBarberId \? \{ preselectBarberId \} : \{\}/);
});
