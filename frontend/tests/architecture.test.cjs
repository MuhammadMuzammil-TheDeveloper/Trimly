const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const babel = require('@babel/core');
const { SRC, loader, hookRuntime, native, tick, deferred, pressText, all } = require('./support/ui.cjs');

test('UI uses domain services, reusable controls stay independent, and only navigation or screens compose screens', () => {
  const problems = [];
  const paths = new Set(fs.readdirSync(SRC, { recursive: true }).map(file => file.split(path.sep).join('/')));
  const graph = new Map();
  for (const file of paths) {
    if (!file.endsWith('.js')) continue;
    const name = file;
    const imports = new Set();
    graph.set(name, imports);
    const ui = /^(screens|components|navigation|hooks)\//.test(name);
    const report = message => problems.push(name + ' ' + message);
    function check(spec) {
      if (!spec) return;
      const target = spec.startsWith('.') ?
        path.posix.join(path.posix.dirname(name), spec).replace(/\.js$/, '') : spec;
      if (spec.startsWith('.')) {
        const resolved = [target, target + '.js', target + '/index.js']
          .find(candidate => paths.has(candidate) && !fs.statSync(path.join(SRC, candidate)).isDirectory());
        if (!resolved) report('missing or incorrectly cased import ' + spec);
        else if (resolved.endsWith('.js')) imports.add(resolved);
      }
      if (ui && ['axios', 'services/api', 'services/apiRequest'].includes(target)) report('imports ' + spec);
      if (target.startsWith('screens/') && !/^(screens|navigation)\//.test(name)) report('imports ' + spec);
      if (/^(theme|components\/ui)\//.test(name) &&
          /^(services|store|navigation|constants\/Colors|components\/(?!ui))/.test(target)) report('imports ' + spec);
    }
    const ast = babel.parseSync(fs.readFileSync(path.join(SRC, file), 'utf8'), {
      babelrc: false, configFile: false, parserOpts: { plugins: ['jsx'] },
    });
    babel.traverse(ast, {
      noScope: true,
      StringLiteral({ node }) {
        if (name.startsWith('components/ui/') && /^(#[0-9a-f]{3,8}$|rgba?\()/i.test(node.value)) {
          report('use a semantic theme color for ' + node.value);
        }
      },
      ImportDeclaration({ node }) { check(node.source.value); },
      ExportNamedDeclaration({ node }) { check(node.source?.value); },
      ExportAllDeclaration({ node }) { check(node.source.value); },
      CallExpression({ node }) {
        if (node.callee.name === 'require' || node.callee.type === 'Import') check(node.arguments[0]?.value);
        if (ui && node.callee.name === 'fetch') report('calls fetch');
      },
    });
  }
  const visited = new Set();
  const stack = [];
  function visit(name) {
    const start = stack.indexOf(name);
    if (start >= 0) problems.push('Circular import: ' + [...stack.slice(start), name].join(' -> '));
    if (visited.has(name)) return;
    visited.add(name);
    stack.push(name);
    for (const dependency of graph.get(name)) visit(dependency);
    stack.pop();
  }
  for (const name of graph.keys()) visit(name);
  assert.deepEqual(problems, []);
});

const response = { ok: true, json: async () => ({ layers: [{ type: 'fill' }, { type: 'symbol' }] }) };

test('pin picker waits for opening, retries after failure and retains its selected coordinates', async t => {
  const { react, mount } = hookRuntime();
  const load = loader({
    react, 'react-native': native, 'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '@maplibre/maplibre-react-native': { Map: 'Map', Camera: 'Camera', GeoJSONSource: 'Source', Layer: 'Layer' },
    'expo-location': {}, '@expo/vector-icons': { Ionicons: 'Icon' },
  });
  const fetch = t.mock.method(global, 'fetch', async () => response);
  fetch.mock.mockImplementationOnce(async () => ({ ok: false }));
  const props = { visible: false, initial: { type: 'Point', coordinates: [67, 24.9] } };
  const view = mount(load('components/shared/PinPickerModal').default, props);
  t.after(() => view.unmount());
  view.render();
  assert.equal(fetch.mock.callCount(), 0);
  props.visible = true;
  view.render();
  await tick();
  pressText(view.render(), 'Retry map').props.onPress();
  view.render();
  await tick();
  const tree = view.render();
  assert.equal(fetch.mock.callCount(), 2);
  assert.deepEqual(all(tree, 'Map')[0].props.mapStyle.layers, [{ type: 'fill' }]);
  assert.deepEqual(all(tree, 'Camera')[0].props.initialViewState.center, props.initial.coordinates);
});

test('abandoned map requests and native callbacks cannot replace a newer retry', async t => {
  const { react, mount } = hookRuntime();
  const useMapStyle = loader({ react })('hooks/useMapStyle').default;
  const late = deferred();
  const fetch = t.mock.method(global, 'fetch', async () => response);
  fetch.mock.mockImplementationOnce(() => late.promise);
  const view = mount(() => useMapStyle(true));
  t.after(() => view.unmount());
  const old = view.render();
  old.retry();
  view.render();
  assert.equal(fetch.mock.calls[0].arguments[1].signal.aborted, true);
  await tick();
  late.reject(new Error('offline'));
  old.onFailure();
  await tick();
  const current = view.render();
  assert.equal(current.failed, false);
  assert.equal(current.attempt, 1);
  assert.ok(current.tiles);
});

test('booking reads keep identifiers in one URL segment and forward the session token', async () => {
  const reads = loader({ 'services/apiRequest': { request: (...args) => args } })('services/bookingReads');
  for (const [method, path] of [
    ['readQueueEntry', 'bookings/queue/a%2Fb'],
    ['readAppointment', 'bookings/a%2Fb'],
    ['readAppointmentCode', 'bookings/a%2Fb/appointment-code'],
  ]) assert.deepEqual(await reads[method]('session', 'a/b'), ['session', 'GET', path]);
});

function sheet(animate) {
  const { react, mount } = hookRuntime();
  const events = [];
  let pan;
  const Animated = {
    View: 'AnimatedView',
    Value: class {
      constructor(value) { this.value = value; }
      setValue(value) { this.value = value; events.push(['move', value]); }
      stopAnimation(callback) { events.push(['stop']); callback?.(this.value); }
    },
    spring: (_, config) => ({ start: () => events.push(['spring', config.toValue]) }),
  };
  const load = loader({
    react, 'theme/useTheme': { useThemedStyles: () => ({}) },
    'react-native': { ...native, Animated, PanResponder: { create: handlers => {
      pan = handlers;
      return { panHandlers: {} };
    } } },
  });
  const props = { animate, max: 300, stops: { half: 200, full: 200 }, stop: 'half',
    onStop: name => events.push(['select', name]) };
  const view = mount(load('components/Customer/MapSheet').default, props);
  view.render();
  return { view, pan, props, events };
}

test('dragging to a second stop of equal height settles even without a layout change', () => {
  const { view, pan, events } = sheet(false);
  pan.onPanResponderGrant();
  pan.onPanResponderMove(null, { dy: -25 });
  pan.onPanResponderRelease(null, { dy: -25, vy: -1 });
  assert.deepEqual(events.slice(-3), [['move', 75], ['move', 100], ['select', 'full']]);
  assert.ok(!events.some(([kind]) => kind === 'spring'));
  view.unmount();
});

test('a change to reduced motion stops the spring and applies to existing drag callbacks', () => {
  const { view, pan, props, events } = sheet(true);
  assert.deepEqual(events.at(-1), ['spring', 100]);
  props.animate = false;
  view.render();
  assert.deepEqual(events.slice(-2), [['stop'], ['move', 100]]);
  pan.onPanResponderTerminate();
  assert.deepEqual(events.at(-1), ['move', 100]);
  view.unmount();
  assert.deepEqual(events.at(-1), ['stop']);
});
