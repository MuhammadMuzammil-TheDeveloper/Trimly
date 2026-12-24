const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const babel = require('@babel/core');

const file = path.join(__dirname, '..', 'src', 'utils', 'cardForm.js');
const { code } = babel.transformSync(fs.readFileSync(file, 'utf8'), {
  babelrc: false, configFile: false, filename: file,
  plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')],
});
const mod = { exports: {} };
new Function('module', 'exports', code)(mod, mod.exports);
const { validateCard, formatCardNumber, formatExpiry, formatCvv } = mod.exports;

const good = { cardholder: 'Ali Khan', cardNumber: '4242 4242 4242 4242', expiry: '12/30', cvv: '123' };
const NOW = new Date('2026-12-23T10:00:00Z');

test('a complete card passes', () => {
  assert.deepEqual(validateCard(good, NOW), {});
});

test('each field is checked on its own', () => {
  assert.ok(validateCard({ ...good, cardholder: 'Ali 2' }, NOW).cardholder);
  assert.ok(validateCard({ ...good, cardholder: '' }, NOW).cardholder);
  assert.ok(validateCard({ ...good, cardNumber: '4242 4242' }, NOW).cardNumber);
  assert.ok(validateCard({ ...good, expiry: '13/30' }, NOW).expiry);
  assert.ok(validateCard({ ...good, expiry: '1230' }, NOW).expiry);
  assert.equal(validateCard({ ...good, expiry: '11/26' }, NOW).expiry, 'Card has expired.');
  assert.ok(validateCard({ ...good, cvv: '12' }, NOW).cvv);
  assert.ok(validateCard({ ...good, cvv: '12a' }, NOW).cvv);
});

test('typing is shaped as the customer types', () => {
  assert.equal(formatCardNumber('42424242424242429999'), '4242 4242 4242 4242');
  assert.equal(formatCardNumber('4a24'), '424');
  assert.equal(formatExpiry('1'), '1');
  assert.equal(formatExpiry('123'), '12/3');
  assert.equal(formatExpiry('12/3045'), '12/30');
  assert.equal(formatCvv('12345'), '1234');
});
