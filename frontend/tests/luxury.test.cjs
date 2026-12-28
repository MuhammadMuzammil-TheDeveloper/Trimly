const test = require('node:test');
const assert = require('node:assert/strict');
const { loader, native, hookRuntime, nodes, base } = require('./support/ui.cjs');
const { react } = hookRuntime();
const load = loader({ ...base, react, 'react-native': native });
const { ui, touch } = load('theme/luxury');
const { authColors } = load('theme/auth');
const panel = load('components/shared/Panel');

function luminance(hex) {
  assert.match(hex, /^#[0-9a-f]{6}$/i);
  const channels = hex.slice(1).match(/../g).map(pair => {
    const n = parseInt(pair, 16) / 255;
    return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
  });
  return channels.reduce((sum, value, i) => sum + value * [0.2126, 0.7152, 0.0722][i], 0);
}

function legible(text, background) {
  const [dark, light] = [text, background].map(luminance).sort((a, b) => a - b);
  assert.ok((light + 0.05) / (dark + 0.05) >= 4.5, text + ' on ' + background);
}

test('account, queue and owner panels have legible body and action text', () => {
  for (const bg of [ui.canvas, ui.card, ui.ticket]) {
    for (const style of [panel.ui.muted, panel.ui.error, panel.ui.text, panel.ui.gold, ui.heading]) {
      legible(style.color, bg.backgroundColor);
    }
  }
  for (const bg of [ui.action, panel.ui.danger]) legible(ui.actionText.color, bg.backgroundColor);
  legible(panel.ui.barTitle.color, ui.hero.backgroundColor);
  for (const color of [authColors.text, authColors.textSecondary, authColors.goldDark, authColors.error]) {
    legible(color, authColors.background);
  }
});

test('press feedback preserves selection and clears on release', () => {
  const value = [ui.field, { borderWidth: 2 }];
  const resolve = touch(value);
  assert.deepEqual(resolve({ pressed: true }), [value, ui.pressed]);
  assert.deepEqual(resolve({ pressed: false }), [value, false]);
  for (const style of [ui.action, ui.iconButton, ui.field]) assert.ok(style.minHeight >= 48);
});

test('shared panel keeps the destructive action distinct and disabled state intact', () => {
  const button = panel.Button({ title: 'Leave queue', danger: true, disabled: true });
  assert.equal(button.props.disabled, true);
  const style = Object.assign({}, ...button.props.style({ pressed: false }));
  assert.equal(style.backgroundColor, ui.c.onError);
  assert.ok(style.opacity < 1);
});

for (const compact of [true, false]) {
  test('payment fields keep accessible labels, CVV masking and input bindings, compact=' + compact, () => {
    const PaymentFields = load('components/Customer/PaymentFields').default;
    const form = { values: {}, errors: {}, edit: key => () => key };
    const fields = nodes(PaymentFields({ form, compact })).filter(node => node.type?.name === 'Field');
    const inputs = fields.map(node => nodes(node.type(node.props)).find(child => child.props?.accessibilityLabel).props);
    assert.deepEqual(inputs.map(input => input.accessibilityLabel), ['Cardholder name', 'Card number', 'Expiry', 'CVV']);
    assert.deepEqual(inputs.map(input => input.onChangeText()), ['cardholder', 'cardNumber', 'expiry', 'cvv']);
    assert.equal(inputs[3].secureTextEntry, true);
    assert.ok(inputs.every(input => input.style[0].minHeight >= 48));
  });
}
