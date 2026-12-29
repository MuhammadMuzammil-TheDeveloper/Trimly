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

const A = 'a'.repeat(24), B = 'b'.repeat(24), id = '1'.repeat(24), categoryId = '2'.repeat(24);
const category = { _id: categoryId, name: 'Hair' };
const service = { _id: id, category, name: 'Haircut', durationMinutes: 30, price: 800 };
const body = { name: 'Haircut', categoryId, durationMinutes: 30, price: 800 };
const response = data => ({ data: { success: true, data } });
const catalog = (rows = [service], page = 1, totalPages = 1) =>
  response({ services: rows, page: String(page), totalPages });
const history = { page: '1', totalPages: 2, serviceId: id,
  history: [{ _id: B, newPrice: 800, oldPrice: 0, changedAt: '2026-12-18T10:00:00Z' }] };
const tick = () => new Promise(resolve => setImmediate(resolve));
const pricing = api => loader({ 'services/api': api })('services/ownerService').default;

test('all five owner requests use the selected branch, correct paths and exact fields', async () => {
  const calls = [];
  const record = (verb, reply) => (...args) => { calls.push([verb, ...args]); return reply; };
  const api = pricing({
    get: (...args) => record('get', [catalog([], 2, 2), response([category]), response(history)][calls.length])(...args),
    post: record('post', response(service)),
    put: record('put', response({ _id: id, price: 900 })),
  });
  const base = '/api/owner/services', headers = { Authorization: 'Bearer token' };
  await api.getServices('token', A, 2);
  assert.deepEqual(await api.getCategories('token', A), [category]);
  await api.getPriceHistory('token', A, id, 1);
  await api.createService({ ...body, branchId: B, name: ' Haircut ', duration: 99, category: 'Hair' }, 'token', A);
  await api.updateServicePrice(id, 900, 'token', A);
  assert.deepEqual(calls, [
    ['get', base, { headers, params: { branchId: A, page: 2, limit: 100 } }],
    ['get', '/api/owner/categories', { headers, params: { branchId: A } }],
    ['get', base + '/' + id + '/history', { headers, params: { branchId: A, page: 1, limit: 10 } }],
    ['post', base, { ...body, branchId: A }, { headers }],
    ['put', base + '/' + id, { branchId: A, price: 900 }, { headers }],
  ]);
});

test('missing credentials, branch, bad IDs or invalid service fields never make a request', async () => {
  let calls = 0;
  const send = () => { calls++; };
  const api = pricing({ get: send, post: send, put: send });
  await assert.rejects(api.getServices('', A));
  await assert.rejects(api.getCategories('t'));
  await assert.rejects(api.updateServicePrice(id, 900, 't', ''));
  await assert.rejects(api.getPriceHistory('t', A, undefined, 1));
  await assert.rejects(api.createService(body, 't', 'not-an-id'));
  for (const fields of [{ name: 'AB' }, { name: 'x'.repeat(101) }, { categoryId: '' },
    { price: 49 }, { price: 50001 }, { price: NaN }, { durationMinutes: 4 },
    { durationMinutes: 241 }, { durationMinutes: 30.5 }]) {
    await assert.rejects(api.createService({ ...body, ...fields }, 't', A));
  }
  assert.equal(calls, 0);
});

test('valid minimum and maximum fields are accepted', async () => {
  const api = pricing({ post: (_, data) => response({ ...data, _id: id, category }) });
  for (const [name, price, durationMinutes] of [['Cut', 50, 5], ['A'.repeat(100), 50000, 240]]) {
    await api.createService({ name, price, durationMinutes, categoryId }, 't', A);
  }
});

test('wrong service, wrong page, missing price or invalid response never shows as verified history', async () => {
  for (const data of [{ ...history, serviceId: B }, { ...history, page: 2 }, { ...history, history: [{}] }, {}]) {
    await assert.rejects(pricing({ get: () => response(data) }).getPriceHistory('t', A, id, 1));
  }
});

test('mismatched writes and false success flags are rejected', async () => {
  for (const reply of [response({ ...service, _id: B }), response({ ...service, price: 801 }),
    { data: { success: 'true', data: service } }, response(null)]) {
    await assert.rejects(pricing({ put: () => reply }).updateServicePrice(id, 800, 't', A));
  }
  await assert.rejects(pricing({ post: () => response({ ...service, category: { _id: B } }) })
    .createService(body, 't', A));
});

// Run screen callbacks with a small hook double. No network, native views or device required.
function screen(overrides = {}, selectedId = A) {
  const slots = [], alerts = [], writes = [], effects = [];
  let index = 0;
  const react = {
    ...require('react'),
    useState(initial) {
      const slot = index++;
      if (!(slot in slots)) slots[slot] = initial;
      return [slots[slot], value => { slots[slot] = typeof value === 'function' ? value(slots[slot]) : value; }];
    },
    useRef(value) { return react.useState({ current: value })[0]; },
    useCallback: fn => fn,
    useEffect(fn) { if (!slots[index++]) { slots[index - 1] = true; effects.push(fn); } },
  };
  const auth = { user: { id: A }, token: 't' };
  const salons = { selectedId, loaded: true };
  const store = state => Object.assign(selector => selector(state), { getState: () => state });
  const app = loader({
    react,
    'react-native': {
      Alert: { alert: (...args) => alerts.push(args) }, Platform: { OS: 'android' },
      StyleSheet: { create: styles => styles },
      ...Object.fromEntries('Modal Text View TextInput ScrollView RefreshControl TouchableOpacity ActivityIndicator StatusBar KeyboardAvoidingView'.split(' ').map(k => [k, k])),
    },
    '@expo/vector-icons': { Ionicons: 'Icon', MaterialCommunityIcons: 'Icon' },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    'store/useAuthStore': store(auth),
    'store/useOwnerSalonStore': { __esModule: true, default: store(salons), activeSalonId: state => state.selectedId },
    'services/api': {
      get: url => url.endsWith('/categories') ? response([category]) : catalog(),
      put: (_, data) => { writes.push(data); return response({ ...service, price: data.price }); },
      post: (_, data) => { writes.push(data); return response(service); },
      ...overrides,
    },
  });
  const screenFn = app('screens/Owner/Profile/OwnerServicesScreen').default;
  function render() {
    index = 0;
    const root = screenFn({});
    const tree = root.type(root.props);
    effects.splice(0).forEach(run => run());
    const nodes = [];
    function visit(node) {
      if (Array.isArray(node)) return node.forEach(visit);
      if (!node?.props || node.props.visible === false) return;
      nodes.push(node);
      visit(node.props.children);
    }
    visit(tree);
    return nodes;
  }
  const find = (type, predicate) => render().find(n => n.type === type && predicate(n.props))?.props;
  const contains = (node, label) => Array.isArray(node)
    ? node.some(child => contains(child, label))
    : node?.props ? contains(node.props.children, label) : node === label;
  const button = label => find('TouchableOpacity', p => contains(p.children, label));
  const input = placeholder => find('TextInput', p => p.placeholder === placeholder);
  const text = label => find('Text', p => p.children === label);
  render();
  return { load: app, button, input, text, auth, salons, alerts, writes, render,
    refresh: () => find('ScrollView', p => p.refreshControl)?.refreshControl.props.onRefresh(),
  };
}

test('no service request is sent before a salon is selected', async () => {
  let reads = 0;
  const ui = screen({ get: () => { reads++; } }, '');
  await tick();
  assert.equal(reads, 0);
  assert.equal(ui.button('Add service'), undefined);
});

test('catalog reads all pages and category failures disable only creation', async () => {
  const ui = screen({ get: (url, { params }) => {
    if (url.endsWith('/categories')) throw new Error('Categories offline');
    return params.page === 1 ? catalog([service], 1, 2)
      : catalog([{ ...service, _id: B, name: 'Shave' }], 2, 2);
  } });
  await tick();
  assert.ok(ui.text('Shave'));
  assert.ok(ui.text('Categories offline'));
  assert.equal(ui.button('Add service').disabled, true);
  assert.equal(ui.button('Edit price').disabled, false);
  assert.ok(ui.button('View price history'));
});

test('a salon with no categories can still add a service, sent without a category', async () => {
  const ui = screen({ get: url => url.endsWith('/categories') ? response([]) : catalog() });
  await tick();
  assert.equal(ui.button('Add service').disabled, false);
  assert.equal(ui.button('Edit price').disabled, false);
  const sent = [];
  const api = pricing({ post: (_, data) => { sent.push(data); return response({ ...data, _id: id, category: { _id: categoryId, name: 'General' } }); } });
  await api.createService({ name: 'Haircut', price: 500, durationMinutes: 30 }, 't', A);
  assert.equal('categoryId' in sent[0], false);
  // An explicit but malformed category is still refused before any request.
  await assert.rejects(api.createService({ name: 'Haircut', price: 500, durationMinutes: 30, categoryId: 'x' }, 't', A));
  assert.equal(sent.length, 1);
});

test('unchanged and invalid prices send nothing, a rapid double save makes one request', async () => {
  const ui = screen();
  await tick();
  ui.button('Edit price').onPress();
  assert.equal(ui.button('Save price').disabled, true);
  for (const invalid of ['49', '1e3', '900.7', '50001', '800']) {
    ui.input('Enter new price').onChangeText(invalid);
    await ui.button('Save price').onPress();
  }
  assert.equal(ui.writes.length, 0);
  ui.input('Enter new price').onChangeText('900');
  const save = ui.button('Save price').onPress;
  await Promise.all([save(), save()]);
  assert.deepEqual(ui.writes, [{ price: 900, branchId: A }]);
  assert.equal(toastOf(ui.load), 'Changes saved successfully.');
});

test('a switched salon or account invalidates old price callbacks', async () => {
  for (const change of [ui => { ui.salons.selectedId = B; }, ui => { ui.auth.user = { id: B }; }]) {
    const ui = screen();
    await tick();
    ui.button('Edit price').onPress();
    ui.input('Enter new price').onChangeText('900');
    const save = ui.button('Save price').onPress;
    change(ui);
    await save();
    assert.equal(ui.writes.length, 0);
  }
});

test('a save confirmed before a failed reload is reported as saved', async () => {
  let count = 0;
  const ui = screen({ get: url => {
    if (url.endsWith('/categories')) return response([category]);
    if (count++) throw new Error('Reload failed');
    return catalog();
  } });
  await tick();
  ui.button('Edit price').onPress();
  ui.input('Enter new price').onChangeText('900');
  await ui.button('Save price').onPress();
  assert.equal(ui.alerts[0][0], 'Change saved');
  assert.equal(ui.writes.length, 1);
});

test('an ambiguous write only refreshes the menu and never reports success or retries', async () => {
  let calls = 0;
  const ui = screen({ put: () => { calls++; throw new Error('Timeout'); } });
  await tick();
  ui.button('Edit price').onPress();
  ui.input('Enter new price').onChangeText('900');
  await ui.button('Save price').onPress();
  assert.equal(ui.alerts[0][0], 'Check your menu');
  assert.equal(calls, 1);
});

test('create uses the category returned by the salon, trims the name and ignores a double tap', async () => {
  const ui = screen();
  await tick();
  ui.button('Add service').onPress();
  ui.input('e.g. Premium Haircut').onChangeText(' Haircut ');
  ui.input('800').onChangeText('800');
  ui.input('30').onChangeText('30min');
  const submit = () => ui.render().filter(node => node.type === 'TouchableOpacity' &&
    node.props.onPress?.name === 'handleAddService').at(-1).props.onPress;
  await submit()();
  assert.equal(ui.writes.length, 0);
  ui.input('30').onChangeText('30');
  const add = submit();
  await Promise.all([add(), add()]);
  assert.deepEqual(ui.writes, [{ ...body, branchId: A }]);
  assert.equal(toastOf(ui.load), 'Service added successfully.');
});

test('a delayed first page cannot replace a newer refresh or start more requests', async () => {
  let resolve, reads = 0;
  const ui = screen({ get: url => {
    if (url.endsWith('/categories')) return response([category]);
    if (++reads === 1) return new Promise(done => { resolve = done; });
    return catalog([{ ...service, name: 'Haircut updated' }]);
  } });
  await ui.refresh();
  resolve(catalog([service], 1, 2));
  await tick();
  assert.ok(ui.text('Haircut updated'));
  assert.equal(ui.text('Haircut'), undefined);
  assert.equal(reads, 2);
});

test('a pending update after logout cannot show a success alert or start a reload', async () => {
  let resolve, reads = 0;
  const ui = screen({
    get: url => { reads++; return url.endsWith('/categories') ? response([category]) : catalog(); },
    put: () => new Promise(done => { resolve = done; }),
  });
  await tick();
  ui.button('Edit price').onPress();
  ui.input('Enter new price').onChangeText('900');
  const save = ui.button('Save price').onPress();
  ui.auth.token = null;
  resolve(response({ ...service, price: 900 }));
  await save;
  assert.equal(ui.alerts.length, 0);
  assert.equal(reads, 2);
});
