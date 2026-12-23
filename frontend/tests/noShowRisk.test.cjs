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

// ---------- P4-38 no-show risk (barber only) ----------
const factors = (over = {}) => ({ finishedBookings: 8, noShows: 0, lateCancels: 0, recentNoShows: 0, loyaltyDiscount: 0, ...over });
const view = (...args) => loader({})('utils/noShowRisk').riskView(...args);

test('each server level is shown with the server score', () => {
  assert.deepEqual(view({ riskScore: 0, riskLevel: 'LOW', riskFactors: factors() }, 'CONFIRMED'),
    { tone: 'low', label: 'Low risk', score: 0, lines: ['8 finished bookings in the last 12 months', 'No no-shows or late cancellations'] });
  const medium = view({ riskScore: 26, riskLevel: 'MEDIUM', riskFactors: factors({ finishedBookings: 9, noShows: 2 }) });
  assert.equal(medium.label, 'Medium risk'); assert.equal(medium.score, 26);
  assert.ok(medium.lines.includes('2 no-shows'));
  const high = view({ riskScore: 52, riskLevel: 'HIGH',
    riskFactors: factors({ noShows: 4, lateCancels: 1, recentNoShows: 1, loyaltyDiscount: 5 }) });
  assert.deepEqual(high.lines, ['8 finished bookings in the last 12 months', '4 no-shows', '1 late cancellation',
    '1 no-show in the last 30 days', 'Loyalty points lowered the score by 5']);
});

test('the level is never worked out from the number', () => {
  // A score the app would call "high" stays as the server labelled it.
  assert.equal(view({ riskScore: 90, riskLevel: 'LOW', riskFactors: factors() }).label, 'Low risk');
});

test('a customer with no finished booking is a new customer, not a score', () => {
  const v = view({ riskScore: 10, riskLevel: 'LOW', riskFactors: factors({ finishedBookings: 0 }) }, 'PENDING_BARBER');
  assert.deepEqual(v, { tone: 'new', label: 'New customer', score: null, lines: [] });
});

test('missing or invalid risk shows nothing', () => {
  for (const item of [
    {}, { riskScore: 0, riskLevel: 'LOW', riskFactors: null }, // server default for a booking with no customer
    { riskScore: 52, riskLevel: 'HIGH' }, // a score without its counts cannot be explained
    { riskScore: 101, riskLevel: 'HIGH', riskFactors: factors() },
    { riskScore: '52', riskLevel: 'HIGH', riskFactors: factors() },
    { riskScore: 12.5, riskLevel: 'LOW', riskFactors: factors() },
    { riskScore: 30, riskLevel: 'SEVERE', riskFactors: factors() },
    { riskScore: 30, riskLevel: 'MEDIUM', riskFactors: factors({ finishedBookings: -1 }) },
  ]) assert.equal(view(item), null, JSON.stringify(item));
  assert.equal(view(null), null);
});

// The timeline slot as GET /api/barber/dashboard/timeline returns it.
const slot = (over = {}) => ({ time: '10:00', status: 'CONFIRMED', bookingId: 'b1', customerName: 'Ali', customerPhoto: null,
  services: 'Haircut', endTime: '10:30', riskScore: 52, riskLevel: 'HIGH', riskFactors: factors({ noShows: 4 }), ...over });

test('a timeline booking shows the server score and counts', () => {
  const v = view(slot(), slot().status);
  assert.deepEqual([v.tone, v.label, v.score], ['high', 'High risk', 52]);
  assert.ok(v.lines.includes('4 no-shows'));
  for (const status of ['PENDING_BARBER', 'PENDING_CUSTOMER', 'CONFIRMED']) assert.ok(view(slot({ status }), status), status);
});

test('timeline rows with unknown risk, no booking or a finished visit show nothing', () => {
  const unknown = { riskScore: null, riskLevel: null, riskFactors: null };
  assert.equal(view(slot(unknown), 'CONFIRMED'), null);
  for (const status of ['AVAILABLE', 'ON_LEAVE', 'ON_BREAK']) {
    assert.equal(view({ time: '11:00', status }, status), null, status);
  }
  for (const status of ['COMPLETED', 'IN_PROGRESS']) assert.equal(view(slot({ status }), status), null, status);
});

test('a calculated zero is a score, missing data is nothing, and no history is a new customer', () => {
  const zero = view(slot({ riskScore: 0, riskLevel: 'LOW', riskFactors: factors() }), 'CONFIRMED');
  assert.deepEqual([zero.label, zero.score], ['Low risk', 0]);
  assert.equal(view(slot({ riskScore: 0, riskLevel: 'LOW', riskFactors: null }), 'CONFIRMED'), null);
  const fresh = view(slot({ riskScore: 10, riskLevel: 'LOW', riskFactors: factors({ finishedBookings: 0 }) }), 'CONFIRMED');
  assert.deepEqual([fresh.label, fresh.score], ['New customer', null]);
});

test('the dashboard timeline gives a risk row full width and the badge for real bookings only', () => {
  const source = fs.readFileSync(path.join(SRC, 'screens/Barber/BarberDashboardScreen.js'), 'utf8');
  assert.match(source, /riskView\(slot, slot\.status\)/);
  assert.match(source, /<RiskBadge booking=\{slot\} status=\{slot\.status\} \/>/);
  assert.match(source, /!!slot\.bookingId/);
});

test('finished bookings show no risk', () => {
  const item = { riskScore: 52, riskLevel: 'HIGH', riskFactors: factors({ noShows: 4 }) };
  for (const status of ['COMPLETED', 'CANCELLED', 'NO_SHOW', 'IN_PROGRESS', 'REJECTED']) assert.equal(view(item, status), null, status);
  assert.ok(view(item, 'confirmed'));
});

test('only the three risk fields are kept from a booking', () => {
  const { pickRisk } = loader({})('utils/noShowRisk');
  assert.deepEqual(Object.keys(pickRisk({ riskScore: 1, riskLevel: 'LOW', riskFactors: {}, customerId: { _id: 'c' } })),
    ['riskScore', 'riskLevel', 'riskFactors']);
  assert.deepEqual(pickRisk(null), {});
});

function barberStore(appointments) {
  const auth = { token: 'tok', user: { _id: 'barber' }, isAuthenticated: true };
  const authStore = Object.assign(select => select(auth), { getState: () => auth, subscribe: () => () => {} });
  const zustand = { create: make => { let state; const get = () => state; const set = p => { state = { ...state, ...(typeof p === 'function' ? p(state) : p) }; };
    state = make(set, get); return Object.assign(() => state, { getState: get, setState: set }); } };
  return loader({ zustand, 'store/useAuthStore': { __esModule: true, default: authStore },
    'services/BarberService': { __esModule: true, default: { getTodayAppointments: async () => ({ data: { date: '2099-01-05', appointments } }) } },
  })('store/useBarberStore').default;
}

test('today\'s appointments keep the server risk for the card', async () => {
  const store = barberStore([{ _id: 'b1', startTime: '10:00', endTime: '10:30', statusId: { name: 'CONFIRMED' },
    customerId: { _id: 'c1', name: 'Raza' }, services: [{ name: 'Fade' }],
    riskScore: 52, riskLevel: 'HIGH', riskFactors: factors({ noShows: 4 }) }]);
  assert.equal((await store.getState().fetchDashboard()).success, true);
  const [row] = store.getState().appointments;
  assert.equal(row.riskScore, 52); assert.equal(row.riskLevel, 'HIGH'); assert.equal(row.riskFactors.noShows, 4);
  assert.equal(view(row, row.status).label, 'High risk');
});

function badge(booking, status) {
  const { mount, react } = hookRuntime();
  const Badge = loader({ react, 'react-native': { ...native, Modal: 'Modal' }, '@expo/vector-icons': { Ionicons: 'Icon' } })('components/Barber/RiskBadge').default;
  return mount(Badge, { booking, status });
}

test('the badge opens an explanation built from the server counts', async () => {
  const v = badge({ riskScore: 52, riskLevel: 'HIGH', riskFactors: factors({ noShows: 4, lateCancels: 1 }) }, 'CONFIRMED');
  let tree = await settle(v);
  const pill = pressables(tree).find(node => words(node).includes('High risk · 52/100'));
  assert.ok(pill);
  assert.equal(nodes(tree).find(node => node.type === 'Modal').props.visible, false);
  pill.props.onPress();
  tree = await settle(v);
  const modal = nodes(tree).find(node => node.type === 'Modal');
  assert.equal(modal.props.visible, true);
  assert.match(words(modal), /4 no-shows/);
  assert.match(words(modal), /does not change this booking/);
});

test('a new customer badge has no score', async () => {
  const tree = await settle(badge({ riskScore: 10, riskLevel: 'LOW', riskFactors: factors({ finishedBookings: 0 }) }, 'PENDING_BARBER'));
  assert.ok(pressables(tree).some(node => words(node) === 'New customer'));
  assert.ok(!/10\/100/.test(words(tree)));
  assert.equal(await settle(badge({ riskScore: 0, riskLevel: 'LOW', riskFactors: null }, 'CONFIRMED')), null);
});

test('risk is never rendered outside barber screens', () => {
  const walk = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]);
  const users = walk(SRC).filter(file => /RiskBadge|noShowRisk|riskLevel|riskScore/.test(fs.readFileSync(file, 'utf8')))
    .map(file => path.relative(SRC, file).split(path.sep).join('/')).sort();
  assert.deepEqual(users, ['components/Barber/RiskBadge.js', 'components/Barber/TodayAppointmentCard.js',
    'screens/Barber/BarberAppointmentsScreen.js', 'screens/Barber/BarberDashboardScreen.js', 'store/useBarberStore.js',
    'utils/noShowRisk.js']);
});
