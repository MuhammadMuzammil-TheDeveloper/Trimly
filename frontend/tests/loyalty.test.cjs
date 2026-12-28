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

const A = 'a'.repeat(24), B = 'b'.repeat(24);
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}
function harness(api, mocks = {}) {
  let index = 0;
  const slots = [], effects = [], cleanup = [];
  const react = {
    ...require('react'),
    useMemo: make => make(),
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
  const auth = { token: 'token', user: { id: A } };
  const store = state => Object.assign(selector => selector ? selector(state) : state, { getState: () => state });
  const load = loader({
    react,
    zustand: require('./support/ui.cjs').zustand,
    'hooks/useMotionEnabled': { __esModule: true, default: () => false },
    'services/api': api,
    'store/useAuthStore': store(auth),
    'react-native': {
      StyleSheet: { create: s => s },
      ...Object.fromEntries('View ScrollView Text Modal Image Pressable ActivityIndicator StatusBar'.split(' ').map(k => [k, k])),
    },
    '@expo/vector-icons': { Ionicons: 'Icon', MaterialCommunityIcons: 'Icon' },
    '@react-navigation/native': {
      useFocusEffect: fn => react.useEffect(fn, [fn]), useNavigation: () => ({}),
    },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ bottom: 0 }) },
    'components/shared/ReviewList': 'ReviewList',
    'store/useNotificationStore': {},
    ...mocks,
  });
  const render = fn => {
    index = 0;
    const result = fn();
    effects.splice(0).forEach(run => run());
    return result;
  };
  return { load, auth, render, unmount: () => cleanup.forEach(fn => fn?.()) };
}
function nodes(node) {
  if (Array.isArray(node)) return node.flatMap(nodes);
  return node?.props ? [node, ...nodes(node.props.children)] : [];
}
const next = () => new Promise(resolve => setImmediate(resolve));
const summary = { balance: 53, completedCount: 5, visitsUntilBonus: 5, redeemablePoints: 0, nextExpiryAt: null };
const row = { _id: 'entry', type: 'EARN', points: 28, balanceAfter: 53, reason: 'Visit completed (includes 20 bonus)',
  createdAt: '2026-12-31T19:05:00.000Z', bookingId: 'private' };
const pageOf = (items, page = 1, total = items.length) => ({ items, page, total, limit: 10, totalPages: Math.ceil(total / 10) });
const response = data => ({ data: { success: true, data } });
const service = get => loader({ 'services/api': { get } })('services/loyaltyService');
const profilePath = 'screens/Customer/Profile/CustomerProfileScreen';
const rewardsPath = 'screens/Customer/Profile/Rewards';
const textOf = node => Array.isArray(node) ? node.map(textOf).join('') :
  node?.props ? textOf(node.props.children) : ['string', 'number'].includes(typeof node) ? String(node) : '';
const find = (tree, label) => nodes(tree).find(n => n.type === 'Pressable' &&
  (n.props.accessibilityLabel === label || textOf(n) === label));

test('authenticated reads use the existing customer endpoints and page size', async () => {
  const calls = [];
  const s = service((...args) => {
    calls.push(args);
    return response(calls.length === 1 ? summary : pageOf([row], 2, 11));
  });
  const result = await s.getLoyaltySummary('secret');
  assert.equal(result.balance, 53);
  assert.equal(result.completedCount, 5);
  assert.equal(result.visitsUntilBonus, 5);
  // Backend 6b10e24 made redeemablePoints the real spendable balance (it was always 0 before),
  // so it is now passed through for the redemption step on the booking review.
  assert.equal(result.redeemablePoints, 0);
  const history = await s.getLoyaltyHistory('secret', 2);
  assert.equal(history.items[0].balanceAfter, 53);
  assert.equal(history.items[0].title, row.reason);
  assert.equal('bookingId' in history.items[0], false);
  const headers = { Authorization: 'Bearer secret' };
  assert.deepEqual(calls, [
    ['/api/customer/me/loyalty', { headers }],
    ['/api/customer/me/loyalty/history', { headers, params: { page: 2, limit: 10 } }],
  ]);
});
test('missing token and invalid page send no requests', async () => {
  let calls = 0;
  const s = service(() => calls++);
  await assert.rejects(s.getLoyaltySummary(''));
  await assert.rejects(s.getLoyaltyHistory(null, 1));
  for (const page of [0, -1, 1.2, '1']) await assert.rejects(s.getLoyaltyHistory('t', page));
  assert.equal(calls, 0);
});
test('zero and legacy opening balances are independent of the ledger length', async () => {
  for (const balance of [0, 37]) {
    const s = service(url => response(url.endsWith('/history') ? pageOf([]) : { ...summary, balance, completedCount: 0 }));
    assert.equal((await s.getLoyaltySummary('t')).balance, balance);
    assert.deepEqual((await s.getLoyaltyHistory('t', 1)).items, []);
  }
});
test('signed adjustments, reason fallback and server order survive mapping', async () => {
  const s = service(() => response(pageOf([
    { ...row, _id: 'b', type: 'ADJUST', points: -4, balanceAfter: 12, reason: '', createdAt: 'invalid' },
    { ...row, _id: 'a', type: 'ADJUST', points: 16, balanceAfter: 16, reason: 'Opening balance' },
  ])));
  const { items } = await s.getLoyaltyHistory('t', 1);
  assert.deepEqual(items.map(r => [r.title, r.points, r.balanceAfter]), [['Points adjustment', -4, 12], ['Opening balance', 16, 16]]);
  assert.equal(items[0].createdAt, null);
});
for (const [field, value] of [['balance', null], ['balance', '0'], ['balance', NaN], ['completedCount', -1], ['visitsUntilBonus', 1.5]]) {
  test('invalid ' + field + ' ' + JSON.stringify(String(value)) + ' cannot become a zero balance', async () => {
    const s = service(() => response({ ...summary, [field]: value }));
    await assert.rejects(s.getLoyaltySummary('t'), /verify/);
  });
}
test('false and ambiguous success envelopes cannot pass as loyalty records', async () => {
  for (const success of [false, undefined, 'true']) {
    const s = service(() => ({ data: { success, message: 'Try later', data: summary } }));
    await assert.rejects(s.getLoyaltySummary('t'), /Try later/);
  }
});
for (const [label, data] of [
  ['wrong page', pageOf([row], 2, 11)], ['missing rows', pageOf([], 1, 1)],
  ['duplicate ids', pageOf([row, row])], ['bad points', pageOf([{ ...row, points: '8' }])],
  ['missing running balance', pageOf([{ ...row, balanceAfter: undefined }])],
  ['missing id', pageOf([{ ...row, _id: '' }])], ['wrong total pages', { ...pageOf([]), totalPages: 4 }],
]) test(label + ' returns a history error', async () => {
  await assert.rejects(service(() => response(data)).getLoyaltyHistory('t', 1), /history/);
});

test('Profile renders the live balance, opens the existing modal slot and hides it after switching accounts', async () => {
  const calls = [];
  const h = harness({ get: url => { calls.push(url); return response(summary); } });
  const Screen = h.load(profilePath).default;
  const Rewards = h.load(rewardsPath).default;
  const show = () => h.render(Screen);
  assert.match(textOf(show()), /Loading points/);
  await next();
  const card = nodes(show()).find(n => n.props.accessibilityHint === 'Opens your points history');
  assert.match(textOf(card), /53 points/);
  assert.match(textOf(card), /5 paid visits/);
  assert.doesNotMatch(textOf(card), /COMING SOON/);
  assert.deepEqual(calls, ['/api/customer/me/loyalty']);
  card.props.onPress();
  assert.equal(nodes(show()).find(n => n.type === Rewards).props.account, A);
  await next();
  h.auth.user = { _id: B };
  const other = show();
  assert.equal(nodes(other).some(n => n.type === Rewards), false);
  assert.doesNotMatch(textOf(other), /53 points/);
  h.unmount();
});
test('a late summary and an old failure cannot overwrite a refresh', async () => {
  const a = deferred();
  const b = deferred();
  const replies = [a.promise, b.promise, response(summary)];
  const h = harness({ get: () => replies.shift() });
  const hook = h.load('hooks/useLoyalty').default;
  const show = () => h.render(() => hook(A));
  show().reload();
  show().reload();
  show();
  await next();
  a.resolve(response({ ...summary, balance: 800 }));
  b.resolve({ data: { success: false, message: 'old' } });
  await next();
  assert.equal(show().data.balance, 53);
  assert.equal(show().error, undefined);
  h.unmount();
});
test('logout and an account mismatch block a pending response and any new reads', async () => {
  const wait = deferred();
  let calls = 0;
  const h = harness({ get: () => { calls++; return wait.promise; } });
  const hook = h.load('hooks/useLoyalty').default;
  const show = () => h.render(() => hook(A, 1));
  show();
  h.auth.token = null;
  wait.resolve(response(pageOf([row])));
  await next();
  assert.equal(show().data, undefined);
  h.auth.user = { id: B };
  h.auth.token = 'new';
  assert.equal(show().data, undefined);
  assert.equal(calls, 1);
  h.unmount();
});
test('a superseded history page cannot replace the displayed page', async () => {
  const wait = deferred();
  const h = harness({ get: (_, opts) => opts.params.page === 1 ? wait.promise : response(pageOf([row], 2, 11)) });
  const hook = h.load('hooks/useLoyalty').default;
  const show = page => h.render(() => hook(A, page));
  show(1);
  show(2);
  await next();
  wait.resolve(response(pageOf([])));
  await next();
  assert.equal(show(2).data.items[0].id, row._id);
  h.unmount();
});
function sheet(get, details = { data: summary }) {
  let closed = 0, refreshed = 0;
  const h = harness({ get });
  const Rewards = h.load(rewardsPath).default;
  const show = () => h.render(() => Rewards({ account: A,
    summary: { ...details, reload: () => refreshed++ }, close: () => closed++ }));
  return { ...h, show, closed: () => closed, refreshed: () => refreshed };
}
test('a 501 history error preserves the balance, and retry uses the new token', async () => {
  const tokens = [];
  const h = sheet((url, options) => {
    tokens.push(options.headers.Authorization);
    if (tokens.length === 1) throw { response: { status: 501 } };
    return response(pageOf([]));
  });
  h.show();
  await next();
  const failed = h.show();
  assert.match(textOf(failed), /53 points/);
  const state = nodes(failed).find(n => n.props.label === 'history');
  const error = state.type(state.props);
  assert.match(textOf(error), /not available yet/);
  assert.doesNotMatch(textOf(failed), /No points activity/);
  h.auth.token = 'rotated';
  find(error, 'Retry history').props.onPress();
  h.show();
  await next();
  assert.match(textOf(h.show()), /No points activity yet/);
  assert.deepEqual(tokens, ['Bearer token', 'Bearer rotated']);
  h.unmount();
});
test('balance failure preserves history, Karachi dates and server amounts without a redeem button', async () => {
  const h = sheet(() => response(pageOf([row])), { error: 'Offline' });
  h.show();
  await next();
  const result = h.show();
  assert.match(textOf(result), /1 Jan 2027/);
  assert.match(textOf(result), /\+28 points/);
  assert.match(textOf(result), /Balance 53/);
  assert.doesNotMatch(textOf(result), /Redeem|private|Invalid Date/);
  result.props.onRequestClose();
  assert.equal(h.closed(), 1);
  h.unmount();
});
test('next, last and refresh select the right pages, and refresh also updates the card', async () => {
  const pages = [];
  const h = sheet((url, { params }) => {
    pages.push(params.page);
    return response(params.page === 1 ? pageOf(Array.from({ length: 10 }, (_, i) => ({ ...row, _id: String(i) })), 1, 11)
      : pageOf([row], 2, 11));
  });
  h.show();
  await next();
  assert.equal(find(h.show(), 'Previous').props.disabled, true);
  find(h.show(), 'Next').props.onPress();
  h.show();
  await next();
  assert.equal(find(h.show(), 'Next').props.disabled, true);
  find(h.show(), 'Refresh rewards').props.onPress();
  h.show();
  await next();
  assert.equal(h.refreshed(), 1);
  assert.deepEqual(pages, [1, 2, 1]);
  h.unmount();
});
test('a disappearing last page returns to the last valid page', async () => {
  let calls = 0;
  const h = sheet(() => response([
    pageOf(Array.from({ length: 10 }, (_, i) => ({ ...row, _id: String(i) })), 1, 11),
    pageOf([], 2, 1), pageOf([row]),
  ][calls++]));
  h.show();
  await next();
  find(h.show(), 'Next').props.onPress();
  h.show();
  await next();
  h.show();
  h.show();
  await next();
  assert.equal(calls, 3);
  assert.match(textOf(h.show()), /Balance 53/);
  assert.equal(find(h.show(), 'Next'), undefined);
  h.unmount();
});

test('profile touch feedback and portrait fallback preserve edit and notification actions', async () => {
  const routes = [];
  const h = harness({ get: () => response(summary) }, {
    '@react-navigation/native': { useNavigation: () => ({ navigate: r => routes.push(r) }),
      useFocusEffect: () => {} },
  });
  h.auth.user = { id: A, name: 'Hassan Ahmed', profilePhoto: 'photo' };
  const Screen = h.load(profilePath).default;
  const tree = h.render(Screen);
  const edit = find(tree, 'Edit profile');
  assert.ok(edit.props.style({ pressed: true })[1].opacity < 1);
  edit.props.onPress();
  find(tree, 'Notifications').props.onPress();
  assert.deepEqual(routes, ['EditCustomerProfile', 'Notifications']);
  const render = () => h.render(() => {
    const node = nodes(Screen()).find(n => n.type?.name === 'Portrait');
    return node.type(node.props);
  });
  nodes(render()).find(n => n.type === 'Image').props.onError();
  assert.match(textOf(render()), /HA/);
  h.unmount();
});
