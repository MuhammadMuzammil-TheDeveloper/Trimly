const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ui = require('./support/ui.cjs');

const { loader, base, SRC } = ui;

test('text stays English by default and switches to Urdu with its values filled in', () => {
  const { t, setLanguage, onLanguageChange } = loader(base)('utils/barberText');
  const seen = [];
  const stop = onLanguageChange(value => seen.push(value));
  assert.equal(t('{n} total', { n: 3 }), '3 total');
  setLanguage('ur');
  assert.equal(t('{n} total', { n: 3 }), 'کل 3');
  assert.equal(t('Not listed here'), 'Not listed here');
  setLanguage('xx');
  assert.equal(t('Menu'), 'Menu');
  assert.deepEqual(seen, ['ur', 'en']);
  stop();
});

test('every fixed text the barber screens ask for has Urdu', () => {
  const { t, setLanguage } = loader(base)('utils/barberText');
  setLanguage('ur');
  const files = ['screens/Barber/BarberDashboardScreen.js', 'screens/Barber/BarberAppointmentsScreen.js',
    'screens/Barber/BookingRequestDetailsScreen.js', 'screens/Barber/ServiceInProgressScreen.js',
    'components/Barber/BarberMenu.js', 'components/Barber/IncomingRequestBanner.js', 'components/Barber/TodayAppointmentCard.js'];
  const missing = [];
  for (const file of files) {
    const source = fs.readFileSync(path.join(SRC, file), 'utf8');
    for (const found of source.matchAll(/\bt\((?:'((?:[^'\\]|\\.)*)'|"([^"]*)")/g)) {
      const key = found[1] ?? found[2];
      if (t(key) === key) missing.push(key);
    }
  }
  assert.deepEqual(missing, []);
});
