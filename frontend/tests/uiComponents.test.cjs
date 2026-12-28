const test = require('node:test');
const assert = require('node:assert/strict');
const { hookRuntime, loader, native, zustand, all, text } = require('./support/ui.cjs');

function setup(overrides = {}) {
  const { react, mount } = hookRuntime();
  const load = loader({
    react, zustand, 'react-native': { ...native,
      Animated: { View: 'View', Value: class { setValue() {} stopAnimation() {} } },
      ...overrides,
    },
    'hooks/useMotionEnabled': () => true,
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 32 }) },
  });
  const components = { ...load('components/ui/Controls'), ...load('components/ui/Surfaces') };
  return {
    view: (name, props) => mount(components[name], props),
    setTheme: load('theme/useTheme').setTheme,
  };
}

test('a pending or disabled action has no press handler and keeps its label', () => {
  const { view } = setup();
  let calls = 0;
  const props = { label: 'View appointment', onPress: () => calls++ };
  const button = view('ActionButton', props);
  button.render().props.onPress();
  props.loading = true;
  const pending = button.render();
  assert.equal(pending.props.onPress, undefined);
  assert.equal(pending.props.accessibilityState.busy, true);
  assert.equal(text(pending), props.label);
  props.loading = false;
  props.disabled = true;
  assert.equal(button.render().props.onPress, undefined);
  assert.equal(calls, 1);
});

test('tabs only request a change for another enabled option', () => {
  const { view } = setup();
  const calls = [];
  const props = { options: [{ key: 'next', label: 'Upcoming' }, { key: 'old', label: 'Past' }],
    value: 'next', onChange: key => calls.push(key) };
  const tabs = view('SegmentedTabs', props);
  const [first, second] = all(tabs.render(), 'Pressable');
  assert.equal(first.props.accessibilityState.selected, true);
  assert.equal(first.props.onPress, undefined);
  second.props.onPress();
  assert.deepEqual(calls, ['old']);
  props.options[1].disabled = true;
  assert.equal(all(tabs.render(), 'Pressable')[1].props.onPress, undefined);
});

test('search keeps the query across theme changes and clears through the screen', () => {
  const { view, setTheme } = setup();
  const props = { value: 'Ali', placeholder: 'Search conversations',
    onChangeText: value => { props.value = value; } };
  const search = view('SearchField', props);
  const before = search.render();
  setTheme('graphite');
  const after = search.render();
  assert.notEqual(after.props.style.backgroundColor, before.props.style.backgroundColor);
  const input = all(after, 'TextInput')[0];
  assert.equal(input.props.value, 'Ali');
  assert.equal(input.props.accessibilityLabel, props.placeholder);
  all(after, 'Pressable')[0].props.onPress();
  assert.equal(props.value, '');
  assert.equal(all(search.render(), 'Pressable').length, 0);
});

test('header respects the safe area once and exposes title and actions', () => {
  const { view } = setup();
  const props = { title: 'Inbox', actions: 'Notifications' };
  const header = view('ScreenHeader', props);
  const tree = header.render();
  assert.equal(tree.props.style[1].paddingTop, tree.props.style[0].paddingTop + 32);
  assert.equal(all(tree, 'Text')[1].props.accessibilityRole, 'header');
  assert.match(text(tree), /trimly Inbox Notifications/);
  props.insetTop = false;
  assert.equal(header.render().props.style[1], false);
});

test('flush cards clip photos independently of the outer shadow', () => {
  const card = setup().view('Card', { flush: true, children: 'Photo' }).render();
  const inner = all(card, 'View')[1];
  assert.equal(card.props.style.overflow, undefined);
  assert.equal(inner.props.style[0].overflow, 'hidden');
  assert.equal(inner.props.style[1], false);
  assert.equal(text(card), 'Photo');
});

test('tab icon follows focus without taking over touches', () => {
  const props = { name: 'calendar', focused: false };
  const icon = setup().view('TabIcon', props);
  assert.equal(all(icon.render(), 'Icon')[0].props.name, 'calendar-outline');
  props.focused = true;
  const tree = icon.render();
  assert.equal(tree.props.pointerEvents, 'none');
  assert.equal(all(tree, 'Icon')[0].props.name, 'calendar');
  assert.ok(tree.props.style[1].backgroundColor);
});

test('press animation resets on release and when a pending action interrupts it', () => {
  const steps = [];
  const Animated = {
    View: 'View',
    Value: class {
      setValue(n) { steps.push(n); }
      stopAnimation() { steps.push('stop'); }
    },
    timing: (_, config) => ({ start: () => {
      assert.equal(config.useNativeDriver, true);
      steps.push(config.toValue);
    } }),
  };
  const props = { label: 'Save', onPress() {} };
  const button = setup({ Animated }).view('ActionButton', props);
  const press = button.render().props;
  press.onPressIn();
  press.onPressOut();
  press.onPressIn();
  props.loading = true;
  button.render();
  assert.deepEqual(steps, [0.97, 1, 0.97, 'stop', 1]);
});
