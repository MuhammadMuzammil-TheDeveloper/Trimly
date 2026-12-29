// Customer discovery: Explore, salon details and favourites.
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
const words = node => (typeof node === 'string' || typeof node === 'number' ? String(node)
  : Array.isArray(node) ? node.map(words).join('') : words(node?.props?.children ?? ''));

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
    memo: type => type,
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
  react.Fragment = 'Fragment';
  const mount = (Component, props) => {
    const host = { slots: [], cursor: 0, effects: [] };
    return {
      props,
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

// Render presentational children with their own hook slots. Stateful flows stay mounted in the host.
const screenRuntime = hookRuntime();
const PURE = ['Feedback', 'SegmentedTabs', 'ScreenHeader', 'SearchField', 'ActionButton', 'SalonRow', 'SalonCard', 'SalonPreview', 'PhotoHero', 'BarberCard', 'ServiceRow', 'FavoriteCard', 'Notice', 'RoundButton'];
function expand(node) {
  if (Array.isArray(node)) return node.map(expand);
  if (!node || typeof node !== 'object') return node;
  if (typeof node.type === 'function' && PURE.includes(node.type.name)) {
    const child = screenRuntime.mount(node.type, node.props);
    const tree = child.render();
    child.unmount();
    return expand(tree);
  }
  const props = { ...node.props, children: expand(node.props?.children) };
  if (props.heading) props.children = [expand(props.heading), props.children];
  if (node.type === 'FlatList') {
    const rows = (props.data || []).map((item, index) => props.renderItem({ item, index }));
    props.children = expand([props.ListHeaderComponent, ...(rows.length ? rows : [props.ListEmptyComponent])]);
  }
  return { ...node, props };
}
const settle = async (view, times = 8) => {
  let tree;
  for (let i = 0; i < times; i++) { tree = view.render(); await tick(); }
  return expand(tree);
};
const all = (tree, type) => nodes(tree).filter(n => n.type === type || n.type?.name === type);
const labelled = (tree, pattern) => nodes(tree).find(n => pattern.test(n.props?.accessibilityLabel || '') && n.props.onPress);
const pressText = (tree, title) => all(tree, 'Pressable').find(n => words(n).trim() === title);

const id = n => String(n).repeat(24).slice(0, 24);
const salon = (n, lng, lat, over = {}) => ({ _id: id(n), name: 'Salon ' + n, area: 'Gulshan', city: 'Karachi', address: 'Street ' + n,
  isOpen: true, avgRating: 4.5, ratingCount: 10, location: { type: 'Point', coordinates: [lng, lat] }, ...over });
const A = salon(1, 67.01, 24.86), B = salon(2, 67.09, 24.92), D = salon(3, 67.0101, 24.8601);
const { rankBarbers } = loader({ 'services/api': { __esModule: true, default: {} } })('services/bookingService');
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

function harness(over = {}) {
  const { mount, react } = screenRuntime;
  const session = { token: 'tok', user: { _id: 'me' } };
  const auth = Object.assign(select => (select ? select(session) : session), { getState: () => session });
  const calls = [], alerts = [], routes = [], camera = [], backs = [];
  const note = (name, result) => async (...args) => { calls.push([name, ...args]); return typeof result === 'function' ? result(...args) : result; };
  const salons = { getSalons: note('all', [A, B]), getNearbySalons: note('nearby', [A, B]),
    searchSalons: note('search', [B]), getSalonsByArea: note('search', [B]),
    getSalonDetails: note('details', key => ({ ...A, _id: key, coverPhoto: null, gallery: [] })),
    getSalonServices: note('services', []), getSalonBarbers: note('barbers', { barbers: [] }),
    getRecommendations: note('recommendations', null), ...over.salons };
  const favourites = { getFavoriteSalons: note('favSalons', { favorites: [] }), getFavoriteBarbers: note('favBarbers', { favorites: [] }),
    addFavoriteSalon: note('addSalon', {}), removeFavoriteSalon: note('removeSalon', {}),
    addFavoriteBarber: note('addBarber', {}), removeFavoriteBarber: note('removeBarber', {}), ...over.favourites };
  const booking = { getSalonBarbers: (...a) => salons.getSalonBarbers(...a), getRecommendedBarbers: note('ranked', { groups: {} }),
    remindWhenBreakEnds: note('remind', { success: true }), ...over.booking };
  const cameraRef = Object.fromEntries(['easeTo', 'fitBounds', 'zoomTo', 'flyTo', 'jumpTo']
    .map(name => [name, (...args) => camera.push([name, ...args])]));
  class Value { constructor(v) { this.v = v; } setValue(v) { this.v = v; } stopAnimation(fn) { fn?.(this.v); } }
  const focus = { listeners: [] };
  const nav = { navigate: (...args) => routes.push(args), goBack: () => routes.push(['back']), canGoBack: () => true,
    isFocused: () => true, setParams() {}, addListener: () => () => {}, getParent: () => nav };
  const load = loader({
    react,
    zustand: require('./support/ui.cjs').zustand,
    'hooks/useMotionEnabled': () => false,
    'react-native': {
      StatusBar: 'StatusBar',
      View: 'View', Text: 'Text', ScrollView: 'ScrollView', FlatList: 'FlatList', Pressable: 'Pressable', TextInput: 'TextInput',
      ActivityIndicator: 'ActivityIndicator', Image: 'Image', Modal: 'Modal', RefreshControl: 'RefreshControl',
      StyleSheet: { create: v => v, absoluteFill: {}, absoluteFillObject: {}, hairlineWidth: 1 },
      Alert: { alert: (...args) => alerts.push(args) }, Platform: { OS: 'android', select: v => v.android ?? v.default },
      Animated: { Value, View: 'AnimatedView', spring: (v, c) => ({ start: () => v.setValue(c.toValue) }), timing: (v, c) => ({ start: () => v.setValue(c.toValue) }) },
      PanResponder: { create: handlers => ({ panHandlers: { handlers } }) },
      BackHandler: { addEventListener: (_, fn) => { backs.push(fn); return { remove: () => backs.splice(backs.indexOf(fn), 1) }; } },
      Keyboard: { dismiss() {} }, Linking: { openSettings: async () => {} },
      useWindowDimensions: () => ({ width: 360, height: 720, fontScale: 1 }),
    },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }) },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    '@react-navigation/native': { useIsFocused: () => true, useNavigation: () => nav,
      useFocusEffect: fn => react.useEffect(fn, [fn]) },
    '@maplibre/maplibre-react-native': { Map: 'Map', Camera: 'Camera', Marker: 'Marker', GeoJSONSource: 'GeoJSONSource', Layer: 'Layer' },
    'expo-location': { Accuracy: { Balanced: 3 }, requestForegroundPermissionsAsync: async () => ({ status: 'granted' }),
      getCurrentPositionAsync: async () => ({ coords: { longitude: 67.0, latitude: 24.85 } }), ...over.location },
    'services/salonService': { __esModule: true, default: salons },
    'services/favoriteService': { __esModule: true, default: favourites },
    'services/bookingService': { __esModule: true, default: booking, rankBarbers },
    'store/useAuthStore': { __esModule: true, default: auth },
    'components/shared/ReviewList': { __esModule: true, default: function ReviewList() { return null; } },
    'components/Customer/RecommendationsPanel': { __esModule: true, default: function RecommendationsPanel() { return null; } },
    ...over.mocks,
  });
  return { mount, load, session, calls, alerts, routes, camera, cameraRef, backs, nav, focus, salons };
}

const styleOk = async () => ({ ok: true, json: async () => ({ version: 8, layers: [{ id: 'a', type: 'fill' }, { id: 'b', type: 'symbol' }] }) });

async function explore(over = {}) {
  const h = harness(over);
  const previous = global.fetch;
  global.fetch = over.fetch || styleOk;
  const warn = console.warn, log = console.log;
  h.logs = [];
  console.warn = () => {}; console.log = (...args) => h.logs.push(args);
  h.close = () => { h.view.unmount(); global.fetch = previous; console.warn = warn; console.log = log; };
  h.view = h.mount(h.load('screens/Customer/Explore/ExploreScreen').default, { navigation: h.nav, route: { params: {} } });
  h.tree = async () => {
    const tree = await settle(h.view);
    const cam = all(tree, 'Camera')[0];
    if (cam && !cam.props.ref?.current && cam.props.ref) { cam.props.ref.current = h.cameraRef; return h.tree(); }
    return tree;
  };
  let tree = await h.tree();
  // Explore starts on the list. The map tests open the map first.
  if (!over.list) { pressText(tree, 'Map').props.onPress(); tree = await h.tree(); }
  // The sizes a real device reports.
  for (const node of nodes(tree)) node.props?.onLayout?.({ nativeEvent: { layout: { width: 360, height: node.props.testID === 'explore' ? 640 : 70 } } });
  all(tree, 'Map')[0]?.props.onDidFinishLoadingMap?.({ nativeEvent: null });
  tree = await h.tree();
  h.search = async text => {
    all(await h.tree(), 'TextInput')[0].props.onChangeText(text);
    all(await h.tree(), 'TextInput')[0].props.onSubmitEditing({ nativeEvent: { text } });
    return h.tree();
  };
  return h;
}
const using = (over, run) => async () => { const h = await explore(over); try { await run(h); } finally { h.close(); } };
const press = () => { const event = { stopped: false, nativeEvent: {}, stopPropagation() { event.stopped = true; } }; return event; };
const markerFor = (tree, name) => all(tree, 'Marker').find(n => JSON.stringify(n.props.children?.[0]?.props?.group ?? n.props.children?.props?.group ?? '').includes(name));

// ---------- searching ----------
test('Explore opens as a list, and the Map button shows the map', using({ list: true }, async h => {
  let tree = await h.tree();
  assert.equal(all(tree, 'Map').length, 0);
  assert.equal(all(tree, 'MapSheet').length, 0);
  labelled(tree, /^Save to favourites: Salon 1/).props.onPress();
  labelled(await h.tree(), /^Salon 2,/).props.onPress();
  assert.deepEqual(h.routes.at(-1), ['SalonDetails', { branchId: B._id }]);
  assert.ok(h.calls.some(c => c[0] === 'addSalon'));
  pressText(await h.tree(), 'Map').props.onPress();
  tree = await h.tree();
  assert.equal(all(tree, 'Map').length, 1);
  pressText(tree, 'List').props.onPress();
  assert.ok(pressText(await h.tree(), 'Map'));
}));

test('a failed search shows an error and can be retried with the same words', async () => {
  let fail = true;
  const asked = [];
  const search = async text => { asked.push(text); if (fail) throw { response: { data: { error: { message: 'Search is down' } } } }; return [B]; };
  await using({ salons: { searchSalons: search, getSalonsByArea: search } }, async h => {
    let tree = await h.search('Gulshan');
    assert.match(words(tree), /Search is down/);
    fail = false;
    const retry = pressText(tree, 'Try again');
    assert.ok(retry, 'a retry button is shown');
    retry.props.onPress();
    tree = await h.tree();
    assert.deepEqual(asked, ['Gulshan', 'Gulshan']);
    assert.match(words(tree), /Salon 2/);
  })();
});

test('results are a list of salons that can be opened', using({}, async h => {
  const tree = await h.search('Gulshan');
  const row = labelled(tree, /^Salon 2/);
  assert.ok(row, 'the result is selectable');
}));

test('clearing the search brings the unfiltered salons back', using({}, async h => {
  await h.search('Gulshan');
  const before = h.calls.filter(c => c[0] === 'nearby' || c[0] === 'all').length;
  const clear = labelled(await h.tree(), /^Clear search/);
  assert.ok(clear);
  clear.props.onPress();
  const tree = await h.tree();
  assert.equal(h.calls.filter(c => c[0] === 'nearby' || c[0] === 'all').length, before + 1);
  assert.equal(all(tree, 'TextInput')[0].props.value, '');
  assert.match(words(tree), /Salon 1/);
}));

test('a late answer to an earlier search never replaces the newer one', async () => {
  const first = deferred(), second = deferred();
  const search = text => (text === 'first' ? first : second).promise;
  await using({ salons: { searchSalons: search, getSalonsByArea: search } }, async h => {
    await h.search('first');
    // The button may be disabled while loading, but submitting from the keyboard is not.
    await h.search('second');
    second.resolve([B]);
    await h.tree();
    first.resolve([A]);
    const tree = await h.tree();
    assert.match(words(tree), /Salon 2/);
    assert.doesNotMatch(words(tree), /Salon 1/);
  })();
});

test('a refreshed token does not repeat the discovery request', using({}, async h => {
  await h.search('Gulshan');
  const before = h.calls.filter(c => ['all', 'nearby', 'search'].includes(c[0])).length;
  h.session.token = 'fresh';
  await h.tree();
  assert.equal(h.calls.filter(c => ['all', 'nearby', 'search'].includes(c[0])).length, before);
}));

test('another account never receives the previous customer\'s results', async () => {
  const late = deferred();
  await using({ salons: { searchSalons: () => late.promise, getSalonsByArea: () => late.promise } }, async h => {
    await h.search('Gulshan');
    h.session.user = { _id: 'other' };
    late.resolve([salon(9, 67, 24.8)]);
    assert.doesNotMatch(words(await h.tree()), /Salon 9/);
  })();
});

test('no salon data is written to the console', using({}, async h => {
  await h.search('Gulshan');
  assert.equal(h.logs.length, 0);
}));

// ---------- location ----------
test('without location permission every salon is shown with the reason', using({
  location: { requestForegroundPermissionsAsync: async () => ({ status: 'denied' }) },
}, async h => {
  const tree = await h.tree();
  assert.ok(h.calls.some(c => c[0] === 'all'));
  assert.match(words(tree), /Location is off/);
  assert.doesNotMatch(words(tree), /km away|m away/);
}));

test('when the position cannot be found salons are still shown', using({
  location: { getCurrentPositionAsync: async () => { throw new Error('no fix'); } },
}, async h => {
  const tree = await h.tree();
  assert.ok(h.calls.some(c => c[0] === 'all'));
  assert.match(words(tree), /Salon 1/);
  assert.doesNotMatch(words(tree), /could not be found/);
}));

// ---------- map controls ----------
test('zoom buttons move one level at a time', using({}, async h => {
  let tree = await h.tree();
  all(tree, 'Map')[0].props.onRegionDidChange?.({ nativeEvent: { zoom: 12, center: [67, 24.8], bounds: [66.9, 24.7, 67.2, 25], bearing: 0 } });
  tree = await h.tree();
  const before = h.camera.length;
  labelled(tree, /^Zoom in/).props.onPress();
  labelled(tree, /^Zoom in/).props.onPress();
  labelled(tree, /^Zoom out/).props.onPress();
  assert.deepEqual(h.camera.slice(before).map(c => c[2].duration), [0, 0, 0]);
  assert.deepEqual(h.camera.slice(before).map(c => [c[0], c[1]]), [['zoomTo', 13], ['zoomTo', 14], ['zoomTo', 13]]);
}));

test('several results are fitted on the map, one result is centred', using({}, async h => {
  assert.ok(h.camera.some(c => c[0] === 'fitBounds'));
  await h.search('Gulshan');
  const last = h.camera.at(-1);
  assert.equal(last[0], 'easeTo');
  assert.equal(last[1].duration, 0, 'reduced motion keeps the destination and skips camera animation');
  assert.deepEqual(last[1].center, [67.09, 24.92]);
  assert.ok(last[1].padding.bottom > 0, 'the sheet does not cover the salon');
}));

test('when the map cannot load the list still works and the map can be retried', async () => {
  let tries = 0;
  await using({ fetch: async () => { tries++; throw new Error('offline'); } }, async h => {
    let tree = await h.tree();
    assert.match(words(tree), /map could not be loaded/i);
    labelled(tree, /^Salon 1/).props.onPress();
    assert.deepEqual(h.routes.at(-1), ['SalonDetails', { branchId: A._id }]);
    const before = tries;
    labelled(tree, /^Reload the map/).props.onPress();
    await h.tree();
    assert.equal(tries, before + 1);
  })();
});

// ---------- markers ----------
test('one tap on a marker opens that salon and never closes it again', using({}, async h => {
  const event = press();
  markerFor(await h.tree(), 'Salon 2').props.onPress(event);
  assert.equal(event.stopped, true);
  const tree = await h.tree();
  assert.ok(pressText(tree, 'View salon details'));
  const marker = markerFor(tree, 'Salon 2');
  assert.equal([marker.props.children].flat()[0].props.selected, true);
  const [name, options] = h.camera.at(-1);
  assert.equal(name, 'easeTo');
  assert.deepEqual(options.center, [67.09, 24.92]);
  pressText(tree, 'View salon details').props.onPress();
  assert.deepEqual(h.routes.at(-1), ['SalonDetails', { branchId: B._id }]);
}));

test('another marker replaces the selection, an empty map tap and Back dismiss it', using({}, async h => {
  markerFor(await h.tree(), 'Salon 2').props.onPress(press());
  markerFor(await h.tree(), 'Salon 1').props.onPress(press());
  let tree = await h.tree();
  assert.equal(all(tree, 'SalonMarker').filter(n => n.props.selected).length, 1);
  assert.match(JSON.stringify(all(tree, 'SalonMarker').find(n => n.props.selected).props.group), /Salon 1/);
  all(tree, 'Map')[0].props.onPress(press());
  tree = await h.tree();
  assert.equal(pressText(tree, 'View salon details'), undefined);
  markerFor(tree, 'Salon 1').props.onPress(press());
  await h.tree();
  assert.equal(h.backs.at(-1)(), true);
  assert.equal(pressText(await h.tree(), 'View salon details'), undefined);
  // With nothing open, Back returns from the map to the list, and after that leaves the screen.
  assert.equal(h.backs.at(-1)(), true);
  tree = await h.tree();
  assert.ok(pressText(tree, 'Map'));
  assert.equal(h.backs.length, 0);
}));

test('overlapping salons give a list to choose from', async () => {
  await using({ salons: { getNearbySalons: async () => [A, D, B] } }, async h => {
    const tree = await h.tree();
    const group = all(tree, 'Marker').find(n => [n.props.children].flat()[0].props.group.salons.length === 2);
    assert.ok(group, 'the two salons share one marker');
    const event = press();
    group.props.onPress(event);
    assert.equal(event.stopped, true);
    const list = await h.tree();
    assert.match(words(list), /2 salons here/);
    assert.ok(labelled(list, /^Salon 1/) && labelled(list, /^Salon 3/) && !labelled(list, /^Salon 2/));
    labelled(list, /^Salon 3/).props.onPress();
    assert.match(JSON.stringify(all(await h.tree(), 'SalonMarker').find(n => n.props.selected).props.group), /Salon 3/);
  })();
});

test('a salon without a usable position has no marker but stays in the list', async () => {
  const bad = salon(4, 0, 0, { location: { type: 'Point', coordinates: [0, 0] } });
  const none = salon(5, 0, 0, { location: undefined });
  await using({ salons: { getNearbySalons: async () => [bad, none, A] } }, async h => {
    const tree = await h.tree();
    assert.equal(all(tree, 'Marker').length, 1);
    assert.ok(labelled(tree, /^Salon 4/) && labelled(tree, /^Salon 5/));
  })();
});

test('a salon picked while a search is loading stays selected', async () => {
  const slow = deferred();
  await using({ salons: { searchSalons: () => slow.promise, getSalonsByArea: () => slow.promise } }, async h => {
    const tree = await h.search('x');
    markerFor(tree, 'Salon 1').props.onPress(press());
    await h.tree();
    const moves = h.camera.length;
    slow.resolve([B]);
    const after = await h.tree();
    assert.ok(pressText(after, 'View salon details'));
    assert.equal(h.camera.length, moves, 'the camera stays on the chosen salon');
  })();
});

test('closing a salon picked in the results returns to the results', using({}, async h => {
  labelled(await h.search('Gulshan'), /^Salon 2/).props.onPress();
  labelled(await h.tree(), /^Back to the list/).props.onPress();
  assert.ok(labelled(await h.tree(), /^Salon 2/));
}));

test('By area asks for an area first, then filters by it', async () => {
  const asked = [];
  await using({ salons: { getSalonsByArea: async area => { asked.push(area); return [B]; }, searchSalons: async () => { throw new Error('wrong'); } } }, async h => {
    const chip = tree => all(tree, 'Pressable').find(n => words(n) === 'By area');
    chip(await h.tree()).props.onPress();
    assert.match(all(await h.tree(), 'TextInput')[0].props.placeholder, /area/i);
    const tree = await h.search('Clifton');
    assert.deepEqual(asked, ['Clifton']);
    assert.match(words(tree), /Salons in Clifton/);
  })();
});

test('no salon nearby opens the sheet and offers every salon', async () => {
  await using({ salons: { getNearbySalons: async () => [] } }, async h => {
    const tree = await h.tree();
    assert.equal(all(tree, 'MapSheet')[0].props.stop, 'half');
    pressText(tree, 'Show all salons').props.onPress();
    assert.match(words(await h.tree()), /Salon 1/);
  })();
});

// ---------- the map's arithmetic ----------
const map = loader()('utils/salonMap');

test('positions are read from every known shape and impossible ones are refused', () => {
  const at = location => map.salonCoordinates({ location });
  assert.deepEqual(at({ coordinates: [67, 24.8] }), [67, 24.8]);
  assert.deepEqual(map.salonCoordinates({ latitude: '24.8', longitude: '67' }), [67, 24.8]);
  for (const bad of [[0, 0], [200, 24], [67, 95], [null, null], ['', ''], [NaN, 1], [67], ['x', 2]]) assert.equal(at({ coordinates: bad }), null);
  assert.equal(map.salonCoordinates(null), null);
});

test('a distance needs both real positions', () => {
  assert.equal(map.distanceLabel(null, A), '');
  assert.equal(map.distanceLabel([67, 24.8], { location: { coordinates: [0, 0] } }), '');
  assert.equal(map.distanceLabel([67, 24], salon(1, 67, 24.01)), '1.1 km away');
  assert.equal(map.distanceLabel([67, 24], salon(1, 67, 24.005)), '600 m away');
});

test('only published https photos are used', () => {
  assert.deepEqual(map.publicPhotos({ coverPhoto: 'http://x/a.jpg', gallery: [pic('g'), pic('g'), pic('p', 'private'), null, 5], photos: [pic('z')] }), [pic('g')]);
  assert.deepEqual(map.publicPhotos(null), []);
  const signed = 'https://res.cloudinary.com/demo/image/upload/s--abc--/v1/a.jpg';
  assert.equal(map.sizedPhoto(signed, 80), signed);
});

test('every salon stays reachable on a crowded map', () => {
  const many = Array.from({ length: 400 }, (_, i) => ({ _id: 's' + i, location: { coordinates: [66.9 + (i % 20) * 0.02, 24.7 + Math.floor(i / 20) * 0.02] } }));
  for (const zoom of [5, 10, 12, 14]) {
    const { groups, selected } = map.groupSalons(many, { zoom, selectedId: 's7' });
    assert.ok(groups.length <= map.MAX_MARKERS);
    assert.equal(groups.reduce((sum, group) => sum + group.salons.length, 0), 399);
    assert.equal(selected.salons[0]._id, 's7');
  }
  assert.equal(map.groupSalons(many, { zoom: 10, bounds: [10, 10, 11, 11] }).groups.length, 0);
});

test('markers of different groups never overlap', () => {
  const near = Array.from({ length: 30 }, (_, i) => ({ _id: 's' + i, location: { coordinates: [67 + ((i * 7) % 30) * 0.003, 24.8 + ((i * 11) % 30) * 0.002] } }));
  const { groups } = map.groupSalons(near, { zoom: 13 });
  groups.forEach((a, i) => groups.slice(i + 1).forEach(b => {
    const [ax, ay] = map.toPixels(a.at, 13), [bx, by] = map.toPixels(b.at, 13);
    assert.ok(Math.abs(ax - bx) >= 168 || Math.abs(ay - by) >= 60);
  }));
});

test('photos are asked for once, a few at a time, and only for salons on screen', async () => {
  const asked = [], open = [];
  const h = harness({ salons: { getSalonDetails: key => { asked.push(key); const d = deferred(); open.push(d); return d.promise; } } });
  const hook = h.load('hooks/useSalonPhotos').default;
  let photosOf;
  const ids = Array.from({ length: 30 }, (_, i) => 's' + i);
  const Probe = () => { photosOf = hook(ids); return null; };
  const first = h.mount(Probe), second = h.mount(Probe);
  first.render(); second.render();
  assert.deepEqual(asked, ['s0', 's1', 's2']);
  open[0].resolve({ coverPhoto: pic('zero') });
  open[1].reject(new Error('no'));
  await tick(); await tick();
  assert.deepEqual(asked, ['s0', 's1', 's2', 's3', 's4']);
  first.render();
  assert.deepEqual(photosOf('s0'), [pic('zero')]);
  assert.deepEqual(photosOf('s1'), []);
  first.unmount(); second.unmount();
  open.slice(2).forEach(d => d.resolve({}));
  await tick(); await tick();
  assert.equal(asked.length, 5, 'nothing is asked after the screens close');
});

// ---------- salon details ----------
const service = (n, over = {}) => ({ _id: id('a' + n).slice(0, 24), name: 'Service ' + n, price: 500 * n, durationMinutes: 30,
  isActive: true, categoryId: { name: 'Hair' }, ...over });
const person = (n, over = {}) => ({ _id: id('b' + n).slice(0, 24), userId: { name: 'Barber ' + n }, isAvailable: true,
  avgRating: 4, ratingCount: 2, specialties: [], ...over });
const pic = (name, type = 'upload') => 'https://res.cloudinary.com/demo/image/' + type + '/v1/' + name + '.jpg';

async function screen(name, params, over = {}) {
  const h = harness(over);
  h.log = console.error; console.error = () => {};
  const view = h.mount(h.load('screens/Customer/Explore/' + name).default, { navigation: h.nav, route: { params } });
  h.tree = () => settle(view);
  h.close = () => { view.unmount(); console.error = h.log; };
  return h;
}
const details = (params, over) => screen('SalonDetailsScreen', { branchId: A._id, ...params }, {
  ...over, salons: { getSalonServices: async () => [service(1), service(2)],
    getSalonBarbers: async () => ({ barbers: [person(1), person(2)] }), ...over?.salons } });
const galleryOf = tree => all(tree, 'SalonGallery')[0];

test('details show the public photos and never the private ones', async () => {
  const h = await details({}, { salons: { getSalonDetails: async () => ({ ...A, coverPhoto: pic('cover'),
    gallery: [pic('one'), pic('secret', 'authenticated')], photos: [pic('old')], storefrontPhoto: pic('front'),
    verification: { cnicFront: pic('cnic') } }) } });
  const tree = await h.tree();
  assert.deepEqual(galleryOf(tree)?.props.photos, [pic('cover'), pic('one')]);
  assert.doesNotMatch(JSON.stringify(tree), /cnic|front\.jpg|secret/);
  h.close();
});

test('a photo that fails is skipped and initials remain when none is left', async () => {
  const h = harness();
  const view = h.mount(h.load('components/Customer/SalonThumb').default, { name: 'Royal Cuts', photos: [pic('a'), pic('b')], size: 40 });
  const tried = [];
  for (let i = 0; i < 10; i++) {
    const image = all(await settle(view, 1), 'Image')[0];
    if (!image) break;
    tried.push(image.props.source.uri);
    image.props.onError();
  }
  assert.equal(tried.length, 4);
  assert.match(tried[0], /c_fill,w_80,h_80/);
  assert.equal(tried[1], pic('a'));
  assert.equal(words(await settle(view, 1)), 'RC');
});

test('a token refresh keeps the chosen services', async () => {
  const h = await details();
  pressText(await h.tree(), 'Book services').props.onPress();
  const row = all(await h.tree(), 'Pressable').find(n => /Service 1/.test(words(n)));
  row.props.onPress();
  h.session.token = 'fresh';
  const tree = await h.tree();
  assert.match(words(tree), /1 service/);
  h.close();
});

test('barbers are grouped and a break offers a reminder instead of a booking', async () => {
  const b1 = person(1), b2 = person(2), b3 = person(3, { isAvailable: false });
  const rec = (b, availability) => ({ barberId: b._id, name: b.userId.name, salon: { salonId: A._id }, availability });
  const reminders = [];
  const h = await details({}, { salons: { getSalonBarbers: async () => ({ barbers: [b1, b2] }) },
    booking: { getRecommendedBarbers: async () => ({ groups: { available: [rec(b1, { isBookable: true })],
      onBreak: [rec(b2, { backAt: '15:30', isBookable: false })], onLeave: [rec(b3, { backOn: '2026-12-25', isBookable: false })] } }),
    remindWhenBreakEnds: async barberId => { reminders.push(barberId); return { success: true, message: 'Done' }; } } });
  pressText(await h.tree(), 'Barbers').props.onPress();
  const text = words(await h.tree());
  assert.match(text, /Available.*Barber 1.*On break.*Barber 2.*back at 15:30.*On leave.*Barber 3.*Back 2026-12-25/);
  labelled(await h.tree(), /^Remind me when Barber 2/).props.onPress();
  await h.tree();
  assert.deepEqual(reminders, [b2._id]);
  // The salon page only shows the team; a barber is chosen on the booking screen.
  assert.equal(all(await h.tree(), 'Pressable').some(n => /^Barber \d,/.test(n.props.accessibilityLabel)), false);
  h.close();
});

test('a team that fails to load is not shown as an empty team', async () => {
  let fail = true;
  const h = await details({}, { salons: { getSalonBarbers: async () => { if (fail) throw new Error('Team is down'); return { barbers: [person(1)] }; } } });
  pressText(await h.tree(), 'Barbers').props.onPress();
  let tree = await h.tree();
  assert.match(words(tree), /Team is down/);
  fail = false;
  pressText(tree, 'Load the team again').props.onPress();
  assert.match(words(await h.tree()), /Barber 1/);
  h.close();
});

test('a salon that fails to load can be retried', async () => {
  let fail = true;
  const h = await details({}, { salons: { getSalonDetails: async () => { if (fail) throw new Error('Offline'); return A; } } });
  const tree = await h.tree();
  fail = false;
  pressText(tree, 'Try again').props.onPress();
  assert.match(words(await h.tree()), /Salon 1/);
  h.close();
});

test('a recommended service and barber reach the booking screen, with the same booking values as before', async () => {
  const s = service(2), b = person(2);
  const h = await details({ preselectServiceId: s._id, preselectBarberId: b._id });
  const tree = await h.tree();
  pressText(tree, 'Continue').props.onPress();
  const [name, params] = h.routes.at(-1);
  assert.equal(name, 'BookingDetails');
  assert.deepEqual(Object.keys(params).sort(), ['branchId', 'preselectBarberId', 'salon', 'selectedServices', 'totalAmount', 'totalDuration']);
  assert.deepEqual([params.branchId, params.preselectBarberId, params.totalAmount, params.totalDuration], [A._id, b._id, 1000, 30]);
  assert.deepEqual(params.selectedServices.map(row => row._id), [s._id]);
  h.close();
});

test('a discount is never taken off the total', async () => {
  const s = service(2, { discountPercent: 50, discountedPrice: 500 });
  const h = await details({ preselectServiceId: s._id }, { salons: { getSalonServices: async () => [s] } });
  pressText(await h.tree(), 'Continue').props.onPress();
  assert.equal(h.routes.at(-1)[1].totalAmount, 1000);
  h.close();
});

test('the salon can be saved from its page', async () => {
  const h = await details();
  labelled(await h.tree(), /^Save to favourites: Salon 1/).props.onPress();
  assert.ok(labelled(await h.tree(), /^Remove from favourites: Salon 1/));
  assert.deepEqual(h.calls.find(c => c[0] === 'addSalon'), ['addSalon', A._id, 'tok']);
  h.close();
});

// ---------- favourites ----------
const saved = over => ({ favourites: { getFavoriteSalons: async () => ({ favorites: [{ favoriteId: 'f1', salon: A }] }),
  getFavoriteBarbers: async () => ({ favorites: [{ favoriteId: 'f2', barber: person(1, { currentBranchId: B._id }) },
    { favoriteId: 'f3', barber: person(2, { currentBranchId: null }) }] }), ...over } });

test('a saved salon and a saved barber open the right salon', async () => {
  const h = await screen('FavoritesScreen', {}, saved());
  let tree = await h.tree();
  all(tree, 'Pressable').find(n => /^Salon 1/.test(n.props.accessibilityLabel)).props.onPress();
  assert.deepEqual(h.routes.at(-1), ['SalonDetails', { branchId: A._id }]);
  all(tree, 'Pressable').find(n => /^Barbers/.test(words(n))).props.onPress();
  tree = await h.tree();
  labelled(tree, /^Barber 1/).props.onPress();
  assert.deepEqual(h.routes.at(-1), ['SalonDetails', { branchId: B._id, preselectBarberId: person(1)._id }]);
  const before = h.routes.length;
  labelled(tree, /^Barber 2/).props.onPress();
  assert.equal(h.routes.length, before);
  assert.match(toastOf(h.load), /not working at a salon/);
  h.close();
});

test('saved salons still show when saved barbers fail, and the failure is not called empty', async () => {
  const h = await screen('FavoritesScreen', {}, saved({ getFavoriteBarbers: async () => { throw new Error('Barbers are down'); } }));
  let tree = await h.tree();
  assert.match(words(tree), /Salon 1/);
  all(tree, 'Pressable').find(n => /^Barbers/.test(words(n))).props.onPress();
  tree = await h.tree();
  assert.match(words(tree), /Barbers are down/);
  assert.ok(pressText(tree, 'Try again'));
  h.close();
});

test('favourites of the previous account are never shown', async () => {
  const late = deferred();
  let asked = 0;
  const h = await screen('FavoritesScreen', {}, saved({ getFavoriteSalons: () => (asked++ ? Promise.resolve({ favorites: [] }) : late.promise) }));
  await h.tree();
  h.session.user = { _id: 'other' };
  h.session.token = 'two';
  late.resolve({ favorites: [{ favoriteId: 'f1', salon: A }] });
  assert.doesNotMatch(words(await h.tree()), /Salon 1/);
  h.close();
});

module.exports = { harness, settle, all, words, labelled, pressText, nodes, expand, deferred, id, salon, loader, hookRuntime, A, B };

test('Explore header opens favourites and notifications without submitting a search', using({}, async h => {
  const tree = await h.tree();
  labelled(tree, /^Your favourites$/).props.onPress();
  labelled(tree, /^Notifications$/).props.onPress();
  assert.deepEqual(h.routes.slice(-2), [['Favorites'], ['Notifications']]);
  assert.equal(h.calls.filter(call => call[0] === 'search').length, 0);
}));

test('the map palette changes without mutating sources, filters, geometry or the original daytime style', () => {
  const load = loader();
  const style = load('utils/exploreMapStyle').default;
  const { graphite, light } = load('theme/themes').themes;
  const raw = { sources: { streets: {} }, layers: [
    { id: 'road', type: 'line', filter: ['==', 'class', 'primary'], paint: { 'line-width': 3, 'line-color': 'red' } },
    { id: 'lake', type: 'fill', 'source-layer': 'water' },
    { id: 'labels', type: 'symbol' },
  ] };
  const dark = style(raw, graphite.map);
  assert.equal(dark.layers.length, 2);
  assert.equal(dark.sources, raw.sources);
  assert.deepEqual(dark.layers[0].filter, raw.layers[0].filter);
  assert.equal(dark.layers[0].paint['line-width'], 3);
  assert.equal(dark.layers[0].paint['line-color'], graphite.map.road);
  assert.equal(dark.layers[1].paint['fill-color'], graphite.map.water);
  assert.equal(style(raw, light.map).layers[0].paint['line-color'], 'red');
  assert.equal(raw.layers.length, 3);
});

test('selection uses only public photos, limits the preview to three and links to the right salon', using({
  salons: { getSalonDetails: async key => ({ _id: key, coverPhoto: pic('cover'),
    gallery: [pic('secret', 'private'), pic('one'), pic('two'), pic('three')] }) },
}, async h => {
  markerFor(await h.tree(), 'Salon 2').props.onPress(press());
  const tree = await h.tree();
  const gallery = all(tree, 'PreviewPhotos')[0];
  assert.deepEqual(gallery.props.photos, ['cover', 'one', 'two', 'three'].map(name => pic(name)));
  const view = h.mount(gallery.type, gallery.props);
  const tiles = view.render();
  assert.equal(all(tiles, 'Image').length, 3);
  assert.match(words(tiles), /\+1/);
  tiles.props.onPress();
  assert.deepEqual(h.routes.at(-1), ['SalonDetails', { branchId: B._id }]);
  for (let i = 0; i < 10; i++) all(view.render(), 'Image')[0]?.props.onError();
  assert.equal(all(view.render(), 'SalonThumb').length, 1);
  view.unmount();
}));

test('a short screen keeps a compact thumbnail and the salon action', using({}, async h => {
  const first = await h.tree();
  all(first, 'View').find(v => v.props.testID === 'explore').props.onLayout({
    nativeEvent: { layout: { height: 420, width: 320 } },
  });
  markerFor(await h.tree(), 'Salon 2').props.onPress(press());
  const tree = await h.tree();
  assert.equal(all(tree, 'PreviewPhotos').length, 0);
  assert.ok(pressText(tree, 'View salon details'));
}));

test('photo preview has one salon heading and separate save and close buttons', using({
  salons: { getSalonDetails: async key => ({ _id: key, coverPhoto: pic('cover') }) },
}, async h => {
  markerFor(await h.tree(), 'Salon 2').props.onPress(press());
  const tree = await h.tree();
  const headings = all(tree, 'Text').filter(n => n.props.accessibilityRole === 'header' && words(n) === B.name);
  assert.equal(headings.length, 1);
  assert.match(words(tree), /4\.5 \(10 reviews\)/);
  labelled(tree, /^Save to favourites: Salon 2/).props.onPress();
  const saved = await h.tree();
  assert.ok(labelled(saved, /^Remove from favourites: Salon 2/));
  assert.equal(h.routes.length, 0);
  labelled(saved, /^Close$/).props.onPress();
  assert.equal(pressText(await h.tree(), 'View salon details'), undefined);
}));

test('a preview combines the address once and leaves unknown opening hours unspecified', using({}, async h => {
  const view = h.mount(h.load('components/Customer/SalonPreview').default, {
    salon: { ...B, isOpen: undefined, address: 'Street 2, Gulshan, Karachi' },
    distance: '1 km', gallery: true, onOpen() {},
  });
  const copy = words(view.render());
  assert.equal(copy.match(/Gulshan/g)?.length, 1);
  assert.match(copy, /Karachi.*1 km/);
  assert.doesNotMatch(copy, /Open|Closed/);
  view.unmount();
}));

test('service press feedback leaves selection unchanged until a tap, then enables Continue', async () => {
  const h = await details({});
  try {
    pressText(await h.tree(), 'Book services').props.onPress();
    const first = await h.tree();
    const row = all(first, 'Pressable').find(n => n.props.accessibilityRole === 'checkbox');
    assert.equal(row.props.accessibilityState.checked, false);
    assert.ok(row.props.style({ pressed: true }).at(-1).opacity < 1);
    assert.equal(pressText(first, 'Continue').props.disabled, true);
    row.props.onPress();
    const next = await h.tree();
    assert.equal(all(next, 'Pressable').find(n => n.props.accessibilityRole === 'checkbox').props.accessibilityState.checked, true);
    assert.equal(pressText(next, 'Continue').props.disabled, false);
  } finally { h.close(); }
});

test('favourites tabs keep their counts and selected state when changing lists', async () => {
  const h = await screen('FavoritesScreen', {}, saved());
  try {
    const tabs = tree => all(tree, 'Pressable').filter(n => n.props.accessibilityRole === 'tab');
    const before = tabs(await h.tree());
    assert.match(words(before[0]), /Salons \(1\)/);
    assert.deepEqual(before.map(t => t.props.accessibilityState.selected), [true, false]);
    before[1].props.onPress();
    const after = tabs(await h.tree());
    assert.deepEqual(after.map(t => t.props.accessibilityState.selected), [false, true]);
    assert.deepEqual(after.map(words), before.map(words));
  } finally { h.close(); }
});
