// Shared harness for screen and store tests: a module loader with mocks, a small hook runtime
// and helpers to read what a screen rendered. Not a test file: node --test only picks up *.test.cjs.
const fs = require('node:fs');
const path = require('node:path');
const babel = require('@babel/core');

const SRC = path.join(__dirname, '..', '..', 'src');

// Mocks are keyed by a bare package name, or by a path under src without ".js".
function loader(given = {}) {
  // The toast host is drawn inside some Modals; screen tests read utils/toast instead.
  const mocks = { 'components/shared/ToastHost': { __esModule: true, default: () => null }, ...given };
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
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
};

const nodes = node => (Array.isArray(node) ? node.flatMap(nodes)
  : node && typeof node === 'object' ? [node, ...nodes(node.props?.children)] : []);
const words = node => (typeof node === 'string' || typeof node === 'number' ? String(node)
  : Array.isArray(node) ? node.map(words).join(' ') : words(node?.props?.children ?? ''));
const text = node => words(node).replace(/\s+/g, ' ').trim();
const all = (tree, type) => nodes(tree).filter(n => n.type === type || n.type?.name === type);

// Renders the named function components in place, so their text and buttons can be read.
const expand = (node, names) => {
  if (Array.isArray(node)) return node.map(child => expand(child, names));
  if (!node || typeof node !== 'object') return node;
  if (typeof node.type === 'function' && names.includes(node.type.name)) return expand(node.type(node.props), names);
  return { ...node, props: { ...node.props, children: expand(node.props?.children, names) } };
};
const pressables = tree => nodes(tree).filter(n => n.props?.onPress);
const pressText = (tree, title) => pressables(tree).find(n => text(n) === title);
const labelled = (tree, pattern) => pressables(tree).find(n => pattern.test(n.props.accessibilityLabel || ''));
const icon = (tree, name) => all(tree, 'Icon').filter(n => n.props.name === name);

const native = {
  View: 'View', Text: 'Text', ScrollView: 'ScrollView', FlatList: 'FlatList', ActivityIndicator: 'ActivityIndicator',
  Pressable: 'Pressable', TouchableOpacity: 'Pressable', StatusBar: 'StatusBar', TextInput: 'TextInput', Switch: 'Switch',
  Image: 'Image', Modal: 'Modal', RefreshControl: 'RefreshControl', KeyboardAvoidingView: 'View', Platform: { OS: 'android' },
  StyleSheet: { create: value => value, absoluteFillObject: {} },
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
    memo: type => type,
    Fragment: 'Fragment',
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
  const mount = (Component, props = {}) => {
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

// Renders a few times, letting promises and effects settle in between.
const settle = async (view, times = 6) => {
  let tree;
  for (let i = 0; i < times; i++) { tree = view.render(); await tick(); }
  return tree;
};

// A session store the tests can change. Subscribers hear every change, as in the app.
function session(first = { token: 'tokA', isAuthenticated: true, user: { _id: 'A' } }) {
  let state = first;
  const listeners = [];
  const store = Object.assign(select => (select ? select(state) : state), {
    getState: () => state,
    subscribe: fn => { listeners.push(fn); return () => {}; },
  });
  return { store, sign: next => { const previous = state; state = { ...state, ...next }; listeners.forEach(fn => fn(state, previous)); } };
}

// zustand's create without React, so stores run on their own.
const zustand = {
  create: make => {
    let value;
    const get = () => value;
    const set = next => { value = { ...value, ...(typeof next === 'function' ? next(value) : next) }; };
    value = make(set, get);
    return Object.assign(select => (select ? select(value) : value), { getState: get, setState: set });
  },
};

// Renders function components in place and keeps their state between renders.
function deepView(Root, props, mount) {
  const hosts = new Map(), seen = new Set();
  const draw = (node, path) => {
    if (Array.isArray(node)) return node.map((child, i) => draw(child, `${path}.${child?.props?.key ?? i}`));
    if (!node || typeof node !== 'object') return node;
    if (typeof node.type === 'function') {
      const key = `${path}/${node.type.name}:${node.props?.key ?? ''}`;
      seen.add(key);
      if (!hosts.has(key)) { const own = {}; hosts.set(key, { own, view: mount(node.type, own) }); }
      const host = hosts.get(key);
      Object.keys(host.own).forEach(name => delete host.own[name]);
      Object.assign(host.own, node.props);
      return draw(host.view.render(), key);
    }
    if (node.type === 'Modal' && !node.props.visible) return null;
    return { ...node, props: { ...node.props, children: draw(node.props?.children, `${path}/${String(node.type)}`) } };
  };
  return {
    render() {
      seen.clear();
      const tree = draw({ type: Root, props }, '');
      for (const [key, host] of hosts) if (!seen.has(key)) { host.view.unmount(); hosts.delete(key); }
      return tree;
    },
    unmount() { hosts.forEach(host => host.view.unmount()); hosts.clear(); },
  };
}

// The screen a nested navigate() ends on, with its params.
const landing = ([root, params]) => {
  const path = [root];
  while (params?.screen) { path.push(params.screen); params = params.params; }
  return { path: path.join('/'), params };
};

const base = {
  '@expo/vector-icons': { Ionicons: 'Icon', MaterialCommunityIcons: 'Icon', FontAwesome5: 'Icon' },
  'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) },
};

// The message of the toast a loaded screen is showing.
const toastOf = load => load('utils/toast').currentToast()?.message;

module.exports = { toastOf, SRC, loader, tick, deferred, expand, nodes, words, text, all, pressables, pressText, labelled, icon, native,
  hookRuntime, settle, session, zustand, base, deepView, landing };
