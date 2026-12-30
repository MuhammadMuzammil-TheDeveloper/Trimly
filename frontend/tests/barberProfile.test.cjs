const test = require('node:test');
const assert = require('node:assert/strict');
const { loader, settle, hookRuntime, expand, words, pressText, labelled } = require('./support/ui.cjs');

function screen({ roles = ['BARBER'], profile = null, error = null, loading = false } = {}) {
  const h = hookRuntime();
  const went = [];
  const user = { _id: 'u1', name: 'Asad Rizvi', email: 'asad@x.test', phone: '03900000159', roles };
  let fetched = 0, loggedOut = 0;
  const alerts = [];
  const load = loader({
    react: h.react,
    'react-native': { View: 'View', Text: 'Text', Image: 'Image', ScrollView: 'ScrollView', Pressable: 'Pressable',
      StatusBar: 'StatusBar', ActivityIndicator: 'ActivityIndicator',
      Alert: { alert: (...a) => alerts.push(a) } },
    'react-native-safe-area-context': { SafeAreaView: 'View' },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'theme/useTheme': { useThemedStyles: make => make({ colors: {}, typography: {}, spacing: {}, radius: {},
      luxury: { glass: {}, panel: {} } }) },
    'utils/salonMap': { initialsOf: () => 'AR' },
    'components/Barber/BarberHeader': { __esModule: true, default: () => null },
    'services/roleMode': { switchMode: (a, mode) => went.push(mode) },
    'utils/toast': { toast: { success() {} } },
    'store/useAuthStore': { __esModule: true, default: () => ({ user, logout: async () => { loggedOut++; } }) },
    'store/useBarberStore': { __esModule: true, default: () => ({ barberProfile: profile, barberProfileError: error,
      barberProfileLoading: loading, fetchMyProfile: () => { fetched++; } }) },
  });
  const navigation = { navigate: name => went.push(name), getParent: () => ({ navigate: name => went.push(name) }) };
  const view = h.mount(load('screens/Barber/BarberProfileScreen').default, { navigation });
  const tree = async () => expand(await settle(view), ['RowGroup', 'InfoRow', 'MenuRow']);
  return { tree, went, alerts, fetched: () => fetched, loggedOut: () => loggedOut };
}

const profile = { isAvailable: false, avgRating: 4.75, ratingCount: 8, bio: 'Ten years of fades.',
  specialties: ['Fade'], currentBranchId: { name: "AT Men's Saloon", area: 'Korangi' } };

test('the profile shows what the server holds and keeps every action', async () => {
  const s = screen({ profile, roles: ['BARBER', 'SALON_OWNER'] });
  const tree = await s.tree();
  for (const part of ["AT Men's Saloon", 'Korangi', 'Not taking bookings', '4.8 (8)', 'Ten years of fades.', 'Fade',
    'asad@x.test', '03900000159']) assert.ok(words(tree).replace(/\s+/g, ' ').includes(part), part);
  pressText(tree, 'Edit profile').props.onPress();
  labelled(tree, /^Edit bio/).props.onPress();
  for (const label of ['My reviews', 'My statistics', 'Messages', 'Switch to Owner', 'Change password']) {
    labelled(tree, new RegExp('^' + label + '$')).props.onPress();
  }
  assert.deepEqual(s.went, ['EditCustomerProfile', 'BarberEditAbout', 'Reviews', 'BarberStatistics', 'Inbox', 'Owner', 'UpdatePassword']);
  labelled(tree, /^Log out$/).props.onPress();
  assert.equal(s.loggedOut(), 0);
  await s.alerts[0][2][1].onPress();
  assert.equal(s.loggedOut(), 1);
});

test('before the profile arrives nothing is claimed, and a failure can be retried', async () => {
  const s = screen({ error: 'Could not load.' });
  const tree = await s.tree();
  assert.doesNotMatch(words(tree), /Taking bookings|★|Switch to Owner/);
  assert.equal(labelled(tree, /^Edit bio/).props.disabled, true);
  pressText(tree, 'Could not load.  Tap to retry.')?.props.onPress();
  assert.ok(s.fetched() >= 1);
});
