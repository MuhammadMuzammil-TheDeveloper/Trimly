const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const babel = require('@babel/core');

const file = path.join(__dirname, '..', 'src', 'utils', 'respondBy.js');
const { code } = babel.transformSync(fs.readFileSync(file, 'utf8'), {
  babelrc: false, configFile: false, filename: file,
  plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')],
});
const mod = { exports: {} };
new Function('module', 'exports', code)(mod, mod.exports);
const { respondByText, offPeakDeadlineFromStart } = mod.exports;

// Karachi is UTC+5: 2026-12-23 10:00 UTC is 15:00 there.
const NOW = Date.parse('2026-12-23T05:00:00Z'); // 10:00 on 23 Dec in Karachi

test('the deadline is the visit start minus one hour', () => {
  const start = Date.parse('2026-12-24T12:00:00Z');
  assert.equal(offPeakDeadlineFromStart(start), start - 3600000);
  assert.ok(Number.isNaN(offPeakDeadlineFromStart(NaN)));
});

test('the answer-by time reads as a fixed Karachi time, not a countdown', () => {
  assert.equal(respondByText(Date.parse('2026-12-23T10:00:00Z'), NOW), 'Today, 3:00 PM');
  assert.equal(respondByText(Date.parse('2026-12-24T04:00:00Z'), NOW), 'Tomorrow, 9:00 AM');
  assert.match(respondByText(Date.parse('2026-12-27T10:30:00Z'), NOW), /^Sun 27 Dec, 3:30 PM$/);
});

test('a day is the Karachi day, not the UTC day', () => {
  // 20:00 UTC on the 23rd is 01:00 on the 24th in Karachi.
  assert.equal(respondByText(Date.parse('2026-12-23T20:00:00Z'), NOW), 'Tomorrow, 1:00 AM');
});

test('an unknown time gives no text', () => {
  assert.equal(respondByText(NaN), '');
  assert.equal(respondByText(undefined), '');
});
