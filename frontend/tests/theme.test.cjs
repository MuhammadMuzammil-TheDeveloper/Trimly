const test = require('node:test');
const assert = require('node:assert/strict');
const { loader, hookRuntime } = require('./support/ui.cjs');

const { themes } = loader()('theme/themes');

function luminance(hex) {
  const [r, g, b] = hex.slice(1).match(/../g).map(value => {
    const c = parseInt(value, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

for (const [name, theme] of Object.entries(themes)) {
  test(name + ' provides matching tokens and readable text on solid surfaces', () => {
    const colors = theme.colors;
    assert.deepEqual(Object.keys(colors).sort(), Object.keys(themes.graphite.colors).sort());
    const pairs = {
      background: ['text', 'textMuted', 'danger'], chrome: ['onChrome', 'onChromeMuted'],
      surface: ['onSurface', 'onSurfaceMuted'], card: ['onCard', 'onCardMuted', 'goldOnCard'],
      action: ['onAction'], selected: ['onSelected'], success: ['onSuccess'],
      warning: ['onWarning'], error: ['onError'], info: ['onInfo'],
    };
    for (const [bg, labels] of Object.entries(pairs)) {
      for (const label of labels) {
        const a = luminance(colors[bg]), b = luminance(colors[label]);
        assert.ok((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= 4.5, label);
      }
    }
  });
}

test('mounted styles follow runtime changes and reject invalid names', () => {
  const { react, mount } = hookRuntime();
  const load = loader({
    react,
    'react-native': { StyleSheet: { create: styles => styles } },
    zustand: { create: (init => {
      const store = require('zustand/vanilla').createStore(init);
      return Object.assign(selector => selector(store.getState()), store);
    }) },
  });
  const { useThemedStyles, setTheme } = load('theme/useTheme');
  const makeStyles = theme => ({ body: { ...theme.typography.body, color: theme.colors.text } });
  const view = mount(() => useThemedStyles(makeStyles), {});
  const first = view.render();
  assert.equal(first.body.color, themes.light.colors.text);
  assert.equal(view.render(), first);
  setTheme('graphite');
  const next = view.render();
  assert.equal(next.body.color, themes.graphite.colors.text);
  assert.notEqual(first.body.color, next.body.color);
  for (const name of ['unknown', '__proto__', null]) assert.throws(() => setTheme(name), RangeError);
  assert.equal(view.render(), next);
  setTheme('light');
  assert.deepEqual(view.render(), first);
  view.unmount();
});
