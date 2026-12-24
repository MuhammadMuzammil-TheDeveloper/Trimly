const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const babel = require('@babel/core');

const file = path.join(__dirname, '..', 'src', 'utils', 'barberProfileForm.js');
const { code } = babel.transformSync(fs.readFileSync(file, 'utf8'), {
  babelrc: false, configFile: false, filename: file,
  plugins: [require.resolve('@babel/plugin-transform-modules-commonjs')],
});
const module_ = { exports: {} };
new Function('module', 'exports', code)(module_, module_.exports);
const { addSpecialty, profileBody, sameProfile, BIO_MAX, SPECIALTIES_LIMIT } = module_.exports;

test('a specialty is trimmed and added once, in any letter case', () => {
  assert.deepEqual(addSpecialty([], '  Fade   cuts ').list, ['Fade cuts']);
  assert.ok(addSpecialty(['Fade cuts'], 'fade CUTS').error);
  assert.ok(addSpecialty([], '   ').error);
  assert.ok(addSpecialty([], 'x'.repeat(31)).error);
  assert.ok(addSpecialty(Array.from({ length: SPECIALTIES_LIMIT }, (_, i) => 's' + i), 'one more').error);
});

test('the body carries a trimmed bio and clean specialties, and an empty bio is allowed', () => {
  assert.deepEqual(profileBody('  Hi  ', ['Fade']).body, { bio: 'Hi', specialties: ['Fade'] });
  assert.deepEqual(profileBody('', []).body, { bio: '', specialties: [] });
  assert.ok(profileBody('x'.repeat(BIO_MAX + 1), []).error);
  assert.ok(profileBody('ok', ['']).error);
  assert.ok(profileBody('ok', null).error);
});

test('unchanged text is detected so Save stays off', () => {
  assert.equal(sameProfile({ bio: 'Hi', specialties: ['A'] }, ' Hi ', ['A']), true);
  assert.equal(sameProfile({ bio: 'Hi', specialties: ['A'] }, 'Hi', ['A', 'B']), false);
  assert.equal(sameProfile(null, '', []), true);
});
