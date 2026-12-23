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

// ---------- P4-39 owner discount suggestions ----------
const S1 = '1'.repeat(24), S2 = '2'.repeat(24), G1 = 'a'.repeat(24), G2 = 'b'.repeat(24);
const SV1 = 'c'.repeat(24), SV2 = 'd'.repeat(24), SV3 = 'e'.repeat(24);
const ok = data => ({ data: { success: true, data } });
const suggestion = (over = {}) => ({ suggestionId: G1, date: '2099-01-05', occupancyPercent: 20.8, bookedMinutes: 100,
  capacityMinutes: 480, suggestedDiscountPercent: 15, status: 'PENDING',
  reason: 'Only 20.8% of the barbers\' time is booked on 2099-01-05. A 15% discount can fill the empty slots.', ...over });
const list = (rows, branchId = S1) => ({ branchId, thresholdPercent: 35, daysChecked: 7, totalSuggestions: rows.length, suggestions: rows });
const service = (_id, over = {}) => ({ _id, name: 'Cut ' + _id[0], price: 800, isActive: true, ...over });
const page = (services, n = 1, totalPages = 1) => ok({ services, page: n, totalPages });

function owner(server, { salons = [{ _id: S1, name: 'Gulshan' }], selectedId = '', flag = true } = {}) {
  const { mount, react } = hookRuntime();
  const auth = { token: 'tok', user: { _id: 'owner' } };
  const authStore = Object.assign(select => select(auth), { getState: () => auth, subscribe: () => () => {} });
  const salon = { salons, selectedId, loaded: true, loading: false, error: '', load() {}, select(id) { salon.selectedId = id; } };
  const activeSalonId = ({ salons: rows, selectedId: id }) => rows.length === 1 ? rows[0]._id : rows.some(r => r._id === id) ? id : '';
  const salonStore = Object.assign(select => (select ? select(salon) : salon), { getState: () => salon });
  const calls = [], alerts = [];
  const api = {};
  for (const method of ['get', 'post', 'put', 'patch']) {
    api[method] = async (...args) => { calls.push([method, ...args]); return server[method](...args); };
  }
  const load = loader({ react,
    'react-native': { ...native, Modal: 'Modal', TextInput: 'TextInput', KeyboardAvoidingView: 'KeyboardAvoidingView',
      Platform: { OS: 'android' }, Alert: { alert: (...args) => alerts.push(args) } },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'utils/featureFlags': { supports: name => flag && name === 'discountApplication' },
    'services/api': { __esModule: true, default: api },
    'store/useAuthStore': { __esModule: true, default: authStore },
    'store/useOwnerSalonStore': { __esModule: true, default: salonStore, activeSalonId },
    'screens/Owner/SalonPicker': { __esModule: true, default: () => null },
  });
  return { load, mount, calls, alerts, auth, salon };
}
const ownerService = server => owner(server).load('services/ownerService').default;
const PARTS = ['Panel', 'State', 'Button', 'Field', 'SuggestionCard'];
const show = node => Array.isArray(node) ? node.map(show) : !node || typeof node !== 'object' ? node
  : typeof node.type === 'function' && PARTS.includes(node.type.name) ? show(node.type(node.props))
    : { ...node, props: { ...node.props, children: show(node.props?.children) } };
// Text with numbers included (words() skips them).
const all = node => typeof node === 'string' || typeof node === 'number' ? String(node) : Array.isArray(node)
  ? node.map(all).join('') : node && typeof node === 'object' ? all(node.props?.children) : '';
const ready = async view => show(await settle(view));

test('discount input accepts whole numbers 1 to 70 only', () => {
  const { readDiscount } = loader({})('utils/discountSuggestions');
  assert.equal(readDiscount('1').value, 1);
  assert.equal(readDiscount('70').value, 70);
  assert.equal(readDiscount(' 15 ').value, 15);
  for (const bad of ['0', '71', '1.5', '-3', '', 'ten', '100']) assert.ok(readDiscount(bad).error, bad);
});

test('failures say what happened and whether to read the list again', () => {
  const { decisionFailure } = loader({})('utils/discountSuggestions');
  const fail = (status, code) => ({ response: { status, data: { error: { code, message: 'server says' } } } });
  assert.equal(decisionFailure(fail(409, 'SUGGESTION_ALREADY_DECIDED')).reload, true);
  assert.equal(decisionFailure(fail(409, 'SUGGESTION_EXPIRED')).reload, true);
  assert.equal(decisionFailure(fail(404, 'SUGGESTION_NOT_FOUND')).reload, true);
  assert.equal(decisionFailure(new Error('Network Error')).reload, true);
  assert.deepEqual(decisionFailure(fail(400, 'INVALID_SERVICE')), { reload: false, text: 'server says' });
  assert.equal(decisionFailure(fail(403, 'UNAUTHORIZED')).reload, false);
  assert.match(decisionFailure({ response: { status: 429, data: {} } }).text, /Too many/);
});

test('the list is read for the chosen salon and must come back for it', async () => {
  const calls = [];
  const svc = ownerService({ get: async (url, config) => { calls.push([url, config.params]); return ok(list([suggestion()])); } });
  const data = await svc.getDiscountSuggestions('tok', S1);
  assert.deepEqual(calls[0], ['/api/owner/discount-suggestions', { branchId: S1, days: 7 }]);
  assert.equal(data.thresholdPercent, 35);
  await assert.rejects(ownerService({ get: async () => ok(list([suggestion()], S2)) }).getDiscountSuggestions('tok', S1));
  await assert.rejects(ownerService({ get: async () => ok(list([suggestion({ status: 'MAYBE' })])) }).getDiscountSuggestions('tok', S1));
  await assert.rejects(svc.getDiscountSuggestions('tok', 'not-a-salon'), /Choose a salon/);
});

test('accept and ignore send only the supported fields and confirm the saved status', async () => {
  const sent = [];
  const svc = ownerService({ patch: async (url, body) => {
    sent.push([url, body]);
    return ok(suggestion({ status: url.endsWith('accept') ? 'ACCEPTED' : 'IGNORED' }));
  } });
  await svc.acceptDiscountSuggestion('tok', S1, G1, { serviceIds: [SV1, SV2], discountPercentage: 12 });
  await svc.ignoreDiscountSuggestion('tok', S1, G1);
  assert.deepEqual(sent, [
    [`/api/owner/discount-suggestions/${G1}/accept`, { branchId: S1, serviceIds: [SV1, SV2], discountPercentage: 12 }],
    [`/api/owner/discount-suggestions/${G1}/ignore`, { branchId: S1 }],
  ]);
  for (const bad of [{ serviceIds: [], discountPercentage: 10 }, { serviceIds: [SV1], discountPercentage: 71 },
    { serviceIds: [SV1], discountPercentage: 0 }, { serviceIds: [SV1, SV1], discountPercentage: 10 }]) {
    await assert.rejects(svc.acceptDiscountSuggestion('tok', S1, G1, bad));
  }
  assert.equal(sent.length, 2);
  const wrong = ownerService({ patch: async () => ok(suggestion({ status: 'PENDING' })) });
  await assert.rejects(wrong.ignoreDiscountSuggestion('tok', S1, G1), /Could not confirm/);
});

test('a service discount can be removed with 0 and is confirmed', async () => {
  const sent = [];
  const svc = ownerService({ put: async (url, body) => { sent.push([url, body]); return ok(service(SV1, { discountPercentage: 0 })); } });
  await svc.updateServiceDiscount(SV1, 0, 'tok', S1);
  assert.deepEqual(sent, [[`/api/owner/services/${SV1}`, { branchId: S1, discountPercentage: 0 }]]);
  await assert.rejects(svc.updateServiceDiscount(SV1, 5.5, 'tok', S1));
});

function screen(server, options) {
  const o = owner(server, options);
  const Screen = o.load('screens/Owner/Hub/OwnerDiscountSuggestionsScreen').default;
  const view = o.mount(Screen, { navigation: { goBack() {} } });
  return { ...o, view };
}

test('suggestions show occupancy, the 35% line, the discount and only pending ones can be decided', async () => {
  const s = screen({ get: async () => ok(list([suggestion(), suggestion({ suggestionId: G2, date: '2099-01-06', status: 'ACCEPTED',
    appliedServices: [{ serviceId: SV1, previousDiscountPercent: 0, discountPercent: 15 }] })])) });
  const tree = await ready(s.view);
  const text = all(tree);
  assert.match(text, /20\.8% booked · 1 h 40 min of 8 h · line at 35%/);
  assert.match(text, /Suggested discount: 15%/);
  assert.match(text, /15% set on 1 service\./);
  assert.equal(pressables(tree).filter(n => words(n) === 'Apply').length, 1);
  assert.equal(s.calls[0][2].params.branchId, S1);
});

test('no salon chosen among several means nothing is read', async () => {
  const s = screen({ get: async () => ok(list([])) }, { salons: [{ _id: S1, name: 'A' }, { _id: S2, name: 'B' }] });
  const tree = await ready(s.view);
  assert.equal(s.calls.length, 0);
  assert.doesNotMatch(words(tree), /Suggested discount/);
});

test('an empty week says so', async () => {
  const s = screen({ get: async () => ok(list([])) });
  assert.match(words(await ready(s.view)), /No quiet days/);
});

test('ignoring asks first, then shows the saved decision once', async () => {
  let patches = 0;
  const s = screen({ get: async () => ok(list([suggestion()])),
    patch: async () => { patches++; return ok(suggestion({ status: 'IGNORED' })); } });
  let tree = await ready(s.view);
  button(tree, 'Ignore').props.onPress();
  assert.equal(patches, 0);
  const confirm = s.alerts[0][2].find(b => b.text === 'Ignore');
  confirm.onPress(); confirm.onPress();
  tree = await ready(s.view);
  assert.equal(patches, 1);
  assert.match(words(tree), /Ignored/);
  assert.equal(pressables(tree).filter(n => words(n) === 'Apply').length, 0);
});

test('an already decided suggestion reloads the list instead of claiming success', async () => {
  let reads = 0;
  const s = screen({ get: async () => ok(list([suggestion({ status: ++reads > 1 ? 'ACCEPTED' : 'PENDING' })])),
    patch: async () => { throw { response: { status: 409, data: { error: { code: 'SUGGESTION_ALREADY_DECIDED', message: 'This suggestion was already accepted, ignored or expired' } } } }; } });
  let tree = await ready(s.view);
  button(tree, 'Ignore').props.onPress();
  s.alerts[0][2].find(b => b.text === 'Ignore').onPress();
  tree = await ready(s.view);
  assert.equal(reads, 2);
  assert.match(words(tree), /already accepted/);
  assert.doesNotMatch(words(tree), /ignored\./);
});

test('a salon switch before the reply drops it', async () => {
  let release;
  const s = screen({ get: async () => ok(list([suggestion()])), patch: () => new Promise(r => { release = r; }) },
    { salons: [{ _id: S1, name: 'A' }, { _id: S2, name: 'B' }], selectedId: S1 });
  let tree = await ready(s.view);
  button(tree, 'Ignore').props.onPress();
  s.alerts[0][2].find(b => b.text === 'Ignore').onPress();
  await tick();
  s.salon.selectedId = S2;
  release(ok(suggestion({ status: 'IGNORED' })));
  tree = await ready(s.view);
  assert.doesNotMatch(words(tree), /ignored\./);
});

// ---- the Apply panel ----
function panel(server, { selectedId = S1, flag = true } = {}) {
  const o = owner(server, { salons: [{ _id: S1, name: 'A' }, { _id: S2, name: 'B' }], selectedId, flag });
  const { ApplyDiscount } = o.load('screens/Owner/Hub/OwnerDiscountSuggestionsScreen');
  const done = { applied: [], failed: [], closed: 0 };
  const view = o.mount(ApplyDiscount, { suggestion: suggestion(), scope: { branchId: S1, account: 'owner' }, token: 'tok',
    onClose: () => done.closed++, onApplied: (scope, d) => done.applied.push([scope, d]), onFailed: e => done.failed.push(e) });
  return { ...o, view, done };
}
const field = tree => nodes(tree).find(n => n.type === 'TextInput');
const box = (tree, name) => pressables(tree).find(n => n.props.accessibilityRole === 'checkbox' && words(n).startsWith(name));
const applyButton = tree => pressables(tree).find(n => /^Apply .*service/.test(words(n)) || words(n) === 'Applying…');

test('the panel loads every page of this salon\'s active services and applies to the chosen ones', async () => {
  const sent = [];
  const p = panel({
    get: async (url, config) => config.params.page === 1
      ? page([service(SV1), service(SV2, { isActive: false })], 1, 2) : page([service(SV3, { discountPercentage: 5 })], 2, 2),
    patch: async (url, body) => { sent.push(body); return ok(suggestion({ status: 'ACCEPTED',
      appliedServices: body.serviceIds.map(serviceId => ({ serviceId, discountPercent: body.discountPercentage })) })); },
  });
  let tree = await ready(p.view);
  assert.deepEqual(p.calls.map(c => c[2].params), [{ branchId: S1, page: 1, limit: 100 }, { branchId: S1, page: 2, limit: 100 }]);
  assert.ok(!box(tree, 'Cut d'));
  assert.match(words(tree), /Customers see the lower price when they book/);
  assert.match(words(tree), /now 5% off/);
  assert.equal(words(applyButton(tree)), 'Apply 15% to 2 services');
  box(tree, 'Cut e').props.onPress();
  field(tree).props.onChangeText('12');
  tree = await ready(p.view);
  assert.equal(words(applyButton(tree)), 'Apply 12% to 1 service');
  applyButton(tree).props.onPress(); applyButton(tree).props.onPress();
  await ready(p.view);
  assert.deepEqual(sent, [{ branchId: S1, serviceIds: [SV1], discountPercentage: 12 }]);
  assert.equal(p.done.applied.length, 1);
});

test('invalid percentages and an empty selection cannot be sent', async () => {
  const p = panel({ get: async () => page([service(SV1)]), patch: async () => { throw new Error('should not send'); } });
  let tree = await ready(p.view);
  field(tree).props.onChangeText('80');
  tree = await ready(p.view);
  assert.equal(applyButton(tree).props.disabled, true);
  assert.match(words(tree), /whole number from 1 to 70/);
  field(tree).props.onChangeText('10');
  box(tree, 'Cut c').props.onPress();
  tree = await ready(p.view);
  assert.equal(applyButton(tree).props.disabled, true);
});

test('a salon switch while the panel is open sends nothing', async () => {
  let sent = 0;
  const p = panel({ get: async () => page([service(SV1)]), patch: async () => { sent++; return ok(suggestion({ status: 'ACCEPTED' })); } });
  const tree = await ready(p.view);
  p.salon.selectedId = S2;
  applyButton(tree).props.onPress();
  await ready(p.view);
  assert.equal(sent, 0);
  assert.equal(p.done.failed.length, 1);
});

test('a lost reply closes the panel and asks for a reload, never a false success', async () => {
  const p = panel({ get: async () => page([service(SV1)]), patch: async () => { throw new Error('Network Error'); } });
  const tree = await ready(p.view);
  applyButton(tree).props.onPress();
  await ready(p.view);
  assert.equal(p.done.applied.length, 0);
  assert.equal(p.done.failed.length, 1);
  const { decisionFailure } = loader({})('utils/discountSuggestions');
  assert.equal(decisionFailure(p.done.failed[0]).reload, true);
});

test('a rejected service stays in the panel with the server message', async () => {
  const p = panel({ get: async () => page([service(SV1)]),
    patch: async () => { throw { response: { status: 400, data: { error: { code: 'INVALID_SERVICE', message: 'One or more services do not belong to this salon' } } } }; } });
  let tree = await ready(p.view);
  applyButton(tree).props.onPress();
  tree = await ready(p.view);
  assert.match(words(tree), /do not belong to this salon/);
  assert.equal(p.done.failed.length, 0);
});

// ---- the discountApplication flag ----
const accepts = o => o.calls.filter(c => c[0] === 'patch' && c[1].endsWith('/accept'));

test('discountApplication is off unless it is listed', () => {
  const before = process.env.EXPO_PUBLIC_M5_FEATURES;
  const read = value => { process.env.EXPO_PUBLIC_M5_FEATURES = value; return loader({})('utils/featureFlags').supports('discountApplication'); };
  try {
    assert.equal(read(''), false);
    assert.equal(read('redemption'), false);
    assert.equal(read('redemption, discountApplication'), true);
  } finally { if (before === undefined) delete process.env.EXPO_PUBLIC_M5_FEATURES; else process.env.EXPO_PUBLIC_M5_FEATURES = before; }
});

test('flag off: suggestions stay readable, Apply is disabled and explained, and its handler opens nothing', async () => {
  const s = screen({ get: async () => ok(list([suggestion()])), patch: async () => { throw new Error('should not send'); } }, { flag: false });
  let tree = await ready(s.view);
  assert.match(all(tree), /20\.8% booked/);
  assert.match(all(tree), /Suggested discount: 15%/);
  assert.match(all(tree), /Only 20\.8% of the barbers/);
  assert.match(all(tree), /switched off for now/);
  assert.equal(button(tree, 'Apply').props.disabled, true);
  assert.equal(!!button(tree, 'Ignore').props.disabled, false);
  button(tree, 'Apply').props.onPress();
  tree = await ready(s.view);
  assert.equal(nodes(tree).some(n => n.type?.name === 'ApplyDiscount'), false);
  assert.equal(s.calls.length, 1);
});

test('flag off: Ignore still saves', async () => {
  const s = screen({ get: async () => ok(list([suggestion()])), patch: async () => ok(suggestion({ status: 'IGNORED' })) }, { flag: false });
  button(await ready(s.view), 'Ignore').props.onPress();
  s.alerts[0][2].find(b => b.text === 'Ignore').onPress();
  assert.match(all(await ready(s.view)), /ignored\./);
  assert.deepEqual(s.calls.filter(c => c[0] === 'patch').map(c => c[1]), [`/api/owner/discount-suggestions/${G1}/ignore`]);
});

test('flag off: submitting the Apply panel directly sends no accept request', async () => {
  const p = panel({ get: async () => page([service(SV1)]), patch: async () => ok(suggestion({ status: 'ACCEPTED' })) }, { flag: false });
  let tree = await ready(p.view);
  assert.equal(applyButton(tree).props.disabled, true);
  applyButton(tree).props.onPress();
  tree = await ready(p.view);
  assert.equal(accepts(p).length, 0);
  assert.equal(p.done.applied.length, 0);
  assert.match(words(tree), /switched off for now/);
});

test('flag on: Apply opens the panel with its warning and no pause message', async () => {
  const s = screen({ get: async () => ok(list([suggestion()])) });
  let tree = await ready(s.view);
  assert.doesNotMatch(all(tree), /switched off for now/);
  assert.equal(!!button(tree, 'Apply').props.disabled, false);
  button(tree, 'Apply').props.onPress();
  tree = await ready(s.view);
  assert.equal(nodes(tree).some(n => n.type?.name === 'ApplyDiscount'), true);
});

for (const flag of [false, true]) test(`flag ${flag ? 'on' : 'off'}: an existing discount can be removed in Services`, async () => {
  let discount = 15;
  const o = owner({
    get: async url => url.includes('categor') ? ok([]) : page([service(SV1, { discountPercentage: discount, durationMinutes: 30 })]),
    put: async (url, body) => { discount = body.discountPercentage; return ok(service(SV1, { discountPercentage: discount })); },
  }, { flag });
  const outer = o.mount(o.load('screens/Owner/Profile/OwnerServicesScreen').default, { navigation: { goBack() {} } }).render();
  const view = o.mount(outer.type, outer.props);
  let tree = await ready(view);
  button(tree, 'Remove discount').props.onPress();
  await o.alerts[0][2].find(b => b.text === 'Remove').onPress();
  tree = await ready(view);
  assert.deepEqual(o.calls.filter(c => c[0] === 'put').map(c => [c[1], c[2]]), [[`/api/owner/services/${SV1}`, { branchId: S1, discountPercentage: 0 }]]);
  assert.equal(button(tree, 'Remove discount'), undefined);
});

// ---- P4-39 dated discounts ----
const D1 = 'd'.repeat(24);
const dated = (over = {}) => ({ discountId: D1, branchId: S1, source: 'MANUAL', suggestionId: null, appliesToAllServices: false,
  services: [{ serviceId: SV1, name: 'Cut' }], date: '2099-01-05', startTime: null, endTime: null, discountPercentage: 20,
  status: 'UPCOMING', createdAt: '2026-12-19T00:00:00.000Z', cancelledAt: null, ...over });
const listOf = (rows, over = {}) => ok({ branchId: S1, total: rows.length, page: 1, limit: 20, totalPages: 1, discounts: rows, ...over });

test('dated discounts are listed with filters and checked against the salon', async () => {
  const o = owner({ get: async () => listOf([dated()]) });
  const svc = o.load('services/ownerService').default;
  const data = await svc.listDiscounts('tok', S1, { status: 'UPCOMING', source: 'MANUAL' });
  assert.equal(data.discounts.length, 1);
  assert.deepEqual(o.calls[0].slice(1, 2), ['/api/owner/discounts']);
  assert.deepEqual(o.calls[0][2].params, { branchId: S1, status: 'UPCOMING', source: 'MANUAL', page: 1, limit: 20 });
  for (const bad of [listOf([dated({ branchId: S2 })]), listOf([dated({ status: 'MAYBE' })]), listOf([dated({ startTime: '10:00' })]),
    listOf([dated()], { branchId: S2 }), listOf([dated()], { page: 2 })]) {
    await assert.rejects(ownerService({ get: async () => bad }).listDiscounts('tok', S1), /Unexpected response/);
  }
});

test('a new discount sends the salon, day, window and either chosen services or an explicit all-services choice', async () => {
  const sent = [];
  const svc = ownerService({ post: async (url, body) => { sent.push([url, body]); return ok(dated({ ...body, services: [],
    appliesToAllServices: !body.serviceIds, discountId: D1, status: 'UPCOMING' })); } });
  await svc.createDiscount('tok', S1, { serviceIds: [SV1], date: '2099-01-05', startTime: '14:00', endTime: '18:00', discountPercentage: 20 });
  await svc.createDiscount('tok', S1, { allServices: true, date: '2099-01-05', discountPercentage: 20 });
  assert.deepEqual(sent, [
    ['/api/owner/discounts', { branchId: S1, date: '2099-01-05', discountPercentage: 20, serviceIds: [SV1], startTime: '14:00', endTime: '18:00' }],
    ['/api/owner/discounts', { branchId: S1, date: '2099-01-05', discountPercentage: 20 }],
  ]);
  for (const bad of [{ date: '2099-01-05', discountPercentage: 20 }, { serviceIds: [], date: '2099-01-05', discountPercentage: 20 },
    { serviceIds: [SV1], allServices: true, date: '2099-01-05', discountPercentage: 20 },
    { serviceIds: [SV1], date: '2099-02-30', discountPercentage: 20 }, { serviceIds: [SV1], date: '2099-01-05', discountPercentage: 0 },
    { serviceIds: [SV1], date: '2099-01-05', discountPercentage: 20, startTime: '14:00' },
    { serviceIds: [SV1], date: '2099-01-05', discountPercentage: 20, startTime: '18:00', endTime: '14:00' }]) {
    await assert.rejects(svc.createDiscount('tok', S1, bad), /Check the services/);
  }
  assert.equal(sent.length, 2);
});

test('cancelling confirms the cancelled row for the same discount', async () => {
  const svc = ownerService({ patch: async () => ok(dated({ status: 'CANCELLED', cancelledAt: '2026-12-19T00:00:00.000Z' })) });
  assert.equal((await svc.cancelDiscount('tok', S1, D1)).status, 'CANCELLED');
  await assert.rejects(ownerService({ patch: async () => ok(dated()) }).cancelDiscount('tok', S1, D1), /Could not confirm/);
  await assert.rejects(ownerService({ patch: async () => ok(dated({ discountId: 'e'.repeat(24), status: 'CANCELLED' })) }).cancelDiscount('tok', S1, D1), /Could not confirm/);
});

test('accepting a suggestion sends the window only when one is chosen, and the whole day sends no times', async () => {
  const sent = [];
  const svc = ownerService({ patch: async (url, body) => { sent.push(body); return ok(suggestion({ status: 'ACCEPTED' })); } });
  await svc.acceptDiscountSuggestion('tok', S1, G1, { serviceIds: [SV1], discountPercentage: 15, startTime: '14:00', endTime: '18:00' });
  await svc.acceptDiscountSuggestion('tok', S1, G1, { serviceIds: [SV1], discountPercentage: 15 });
  assert.deepEqual(sent, [{ branchId: S1, serviceIds: [SV1], discountPercentage: 15, startTime: '14:00', endTime: '18:00' },
    { branchId: S1, serviceIds: [SV1], discountPercentage: 15 }]);
});

test('day and window input follow Karachi time rules', () => {
  const { readDay, readWindow, decisionFailure } = loader({})('utils/discountSuggestions');
  assert.equal(readDay('2026-12-20', '2026-12-20').value, '2026-12-20');
  for (const bad of ['2026-12-19', '2026-02-30', '20-12-2026', '']) assert.ok(readDay(bad, '2026-12-20').error, bad);
  assert.deepEqual(readWindow('', ''), { value: {} });
  assert.deepEqual(readWindow('09:00', '17:30'), { value: { startTime: '09:00', endTime: '17:30' } });
  for (const [a, b] of [['09:00', ''], ['', '17:00'], ['9:00', '17:00'], ['25:00', '26:00'], ['18:00', '09:00'], ['10:00', '10:00']]) {
    assert.ok(readWindow(a, b).error, a + '-' + b);
  }
  const fail = (status, code) => ({ response: { status, data: { error: { code, message: 'server says' } } } });
  assert.equal(decisionFailure(fail(400, 'DISCOUNT_IN_PAST')).reload, false);
  assert.equal(decisionFailure(fail(400, 'INVALID_TIME_WINDOW')).text, 'server says');
  assert.equal(decisionFailure(fail(404, 'DISCOUNT_NOT_FOUND')).reload, true);
  assert.equal(decisionFailure(fail(409, 'DISCOUNT_ALREADY_CANCELLED')).reload, true);
});

// ---- barbers' schedule requests ----
const R1 = '7'.repeat(24);
const requestRow = (over = {}) => ({ requestId: R1, barberProfileId: SV3, barberName: 'Ali', effectiveDate: '2099-01-10T00:00:00.000Z',
  createdAt: '2099-01-03T00:00:00.000Z', days: [
    { dayOfWeek: 'MONDAY', isWorkingDay: true, startTime: '10:00', endTime: '18:00', breakStart: '13:00', breakEnd: '14:00', status: 'PENDING' },
    { dayOfWeek: 'TUESDAY', isWorkingDay: false, startTime: '09:00', endTime: '18:00', breakStart: null, breakEnd: null, status: 'PENDING' },
  ], ...over });
const requestList = (rows, branchId = S1) => ok({ branchId, requests: rows });

test('schedule requests are read for the salon and checked', async () => {
  const o = owner({ get: async () => requestList([requestRow()]) });
  const svc = o.load('services/ownerService').default;
  assert.equal((await svc.getScheduleRequests('tok', S1)).requests.length, 1);
  assert.deepEqual(o.calls[0].slice(1, 2), ['/api/owner/schedule/requests']);
  assert.equal(o.calls[0][2].params.branchId, S1);
  for (const bad of [requestList([requestRow()], S2), requestList([requestRow({ days: [] })]),
    requestList([requestRow({ requestId: 'x' })]),
    requestList([requestRow({ days: [requestRow().days[0], requestRow().days[0]] })])]) {
    await assert.rejects(ownerService({ get: async () => bad }).getScheduleRequests('tok', S1), /Unexpected response/);
  }
});

test('a decision names the salon and every day once, and the reply must be the same request', async () => {
  const sent = [];
  const svc = ownerService({ patch: async (url, body) => { sent.push([url, body]); return ok({ _id: R1, reviewedAt: '2099-01-04T00:00:00.000Z' }); } });
  await svc.reviewScheduleRequest('tok', S1, R1, { approvedDays: ['MONDAY'], rejectedDays: ['TUESDAY'] });
  assert.deepEqual(sent, [[`/api/owner/schedule/approve-request/${R1}`, { branchId: S1, approvedDays: ['MONDAY'], rejectedDays: ['TUESDAY'] }]]);
  for (const bad of [{}, { approvedDays: ['MONDAY'], rejectedDays: ['MONDAY'] }, { approvedDays: ['FUNDAY'] }]) {
    await assert.rejects(svc.reviewScheduleRequest('tok', S1, R1, bad), /Choose approve or reject/);
  }
  await assert.rejects(ownerService({ patch: async () => ok({ _id: S1, reviewedAt: 'x' }) })
    .reviewScheduleRequest('tok', S1, R1, { approvedDays: ['MONDAY'] }), /Could not confirm/);
  assert.equal(sent.length, 1);
});

test('the requests screen sends nothing until every day is decided, then one request', async () => {
  const sent = [];
  const s = screen({ get: async () => requestList([requestRow()]),
    patch: async (url, body) => { sent.push(body); return ok({ _id: R1, reviewedAt: '2099-01-04T00:00:00.000Z' }); } });
  const Screen = s.load('screens/Owner/Hub/OwnerScheduleRequestsScreen').default;
  const view = s.mount(Screen, { navigation: { goBack() {} } });
  let tree = await ready(view);
  assert.match(all(tree), /Ali/);
  assert.match(all(tree), /10:00 – 18:00 · break 13:00 – 14:00/);
  assert.match(all(tree), /Day off/);
  const radio = (t, label) => pressables(t).find(n => n.props.accessibilityLabel === label);
  const save = t => pressables(t).find(n => /Save decision|Choose a decision|Saving/.test(words(n)));
  assert.equal(save(tree).props.disabled, true);
  radio(tree, 'Approve Monday').props.onPress();
  tree = await ready(view);
  assert.equal(save(tree).props.disabled, true);
  radio(tree, 'Reject Tuesday').props.onPress();
  tree = await ready(view);
  assert.equal(save(tree).props.disabled, false);
  save(tree).props.onPress();
  const confirm = s.alerts[0][2].find(b => b.text === 'Save');
  confirm.onPress(); confirm.onPress();
  await ready(view);
  assert.deepEqual(sent, [{ branchId: S1, approvedDays: ['MONDAY'], rejectedDays: ['TUESDAY'] }]);
});
