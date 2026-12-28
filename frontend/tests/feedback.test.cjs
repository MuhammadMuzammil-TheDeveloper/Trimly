const test = require('node:test');
const assert = require('node:assert/strict');
const { loader, hookRuntime, native, nodes, text } = require('./support/ui.cjs');
const { react } = hookRuntime();
const load = loader({ react, 'react-native': { ...native, Pressable: 'Pressable' } });
const { Feedback, readState, feedbackStyles } = load('components/ui/Feedback');
const button = tree => nodes(tree).find(node => node.type === 'Pressable');

test('initial loading and failure take priority over an empty result', () => {
  assert.equal(readState({ loading: true, error: 'offline', empty: true }), 'loading');
  assert.equal(readState({ error: 'offline', empty: true }), 'error');
  assert.equal(readState({ empty: true }), 'empty');
  assert.equal(readState({ empty: false }), 'ready');
});

test('keeping visible results after a refresh requires an explicit choice', () => {
  assert.equal(readState({ loading: true, keepData: true }), 'ready');
  assert.equal(readState({ error: 'offline', keepData: true }), 'stale');
  assert.equal(readState({ error: 'offline' }), 'error');
});

test('loading never exposes a retry, and ready renders no placeholder', () => {
  const tree = Feedback({ state: 'loading', action: 'Retry', onAction() {} });
  assert.equal(tree.props.accessibilityState.busy, true);
  assert.equal(button(tree), undefined);
  assert.equal(Feedback({ state: 'ready' }), null);
});

test('a retry calls the correct read without forwarding a native press event', () => {
  const calls = [];
  const props = { state: 'error', message: 'Offline', action: 'Try again', onAction: (...args) => calls.push(args) };
  const tree = Feedback(props);
  assert.match(text(tree), /Offline/);
  const retry = button(tree).props;
  assert.equal(retry.accessibilityLabel, 'Try again');
  retry.onPress({ nativeEvent: {} });
  assert.deepEqual(calls, [[]]);
  assert.equal(button(Feedback({ ...props, disabled: true })).props.onPress, undefined);
  assert.equal(button(Feedback({ ...props, onAction: null })), undefined);
});

test('empty and stale messages use the supplied copy and both themes support full touch targets', () => {
  assert.match(text(Feedback({ state: 'empty', title: 'Nothing saved' })), /Nothing saved/);
  const stale = Feedback({ state: 'stale', message: 'Not refreshed' });
  assert.ok(nodes(stale).some(n => n.props.accessibilityRole === 'alert'));
  for (const theme of Object.values(load('theme/themes').themes)) {
    const styles = feedbackStyles(theme);
    assert.equal(styles.title.color, theme.colors.text);
    assert.ok(styles.button.minHeight >= 48);
  }
});
