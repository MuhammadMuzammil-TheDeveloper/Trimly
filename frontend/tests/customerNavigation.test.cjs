const test = require('node:test');
const assert = require('node:assert/strict');
const { hookRuntime, loader, native, zustand, all, deferred, tick } = require('./support/ui.cjs');

function setup(definitions) {
  const { react, mount } = hookRuntime();
  const setting = deferred();
  let listener;
  const AccessibilityInfo = {
    isReduceMotionEnabled: () => setting.promise,
    addEventListener: (name, fn) => {
      assert.equal(name, 'reduceMotionChanged');
      listener = fn;
      return { remove() { listener = null; } };
    },
  };
  const navigator = () => ({ Navigator: 'Navigator', Screen: 'Screen' });
  const load = loader({
    react, zustand, 'react-native': { ...native, AccessibilityInfo },
    '@react-navigation/native': { getFocusedRouteNameFromRoute: route => route.child },
    '@react-navigation/bottom-tabs': { createBottomTabNavigator: navigator },
    '@react-navigation/native-stack': { createNativeStackNavigator: navigator },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 20 }) },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'navigation/ChatStackNavigator': {}, 'navigation/ExploreTabNavigator': {},
    'screens/Customer/Profile/CustomerProfileScreen': {},
    'screens/Customer/Profile/EditCustomerProfileScreen': {},
    'screens/Customer/Bookings/BookingScreen': {}, 'screens/Auth/UpdatePasswordScreen': {}, 'screens/Auth/ChangeContactScreen': {},
    'screens/shared/notifications/NotificationsScreen': {},
    'hooks/useUnreadChats': { __esModule: true, default: () => 7,
      inboxOptions: unread => ({ tabBarBadge: unread }) },
  });
  const root = load('navigation/CustomerTabNavigator').default();
  const useGlassTabs = load('navigation/useGlassTabs').default;
  const tabs = definitions ? mount(() => ({ props: { screenOptions: useGlassTabs(definitions) } }))
    : mount(all(root, 'Screen')[0].props.component);
  const options = (name = 'Explore', child) => tabs.render().props.screenOptions({ route: { name, child } });
  return { tabs, options, setting, change: value => listener(value), listening: () => !!listener };
}

test('tabs preserve route order, badge forwarding, bottom inset and full-screen chat', () => {
  const { tabs, options } = setup();
  const screens = all(tabs.render(), 'Screen');
  assert.deepEqual(screens.map(s => s.props.name), ['Explore', 'Bookings', 'Inbox', 'Profile']);
  assert.equal(screens[2].props.options.tabBarBadge, 7);
  assert.equal(options('Inbox', 'ChatScreen').tabBarStyle.display, 'none');
  assert.equal(options('Inbox', 'ChatList').tabBarStyle.display, 'flex');
  assert.equal(options().tabBarStyle.paddingBottom, 28);
  assert.equal(options('Bookings').tabBarIcon({ focused: true }).props.name, 'calendar');
  tabs.unmount();
});

test('fades wait for motion permission, update live and unsubscribe', async () => {
  const h = setup();
  assert.equal(h.options().animation, 'none');
  h.setting.resolve(false);
  await tick();
  assert.equal(h.options().animation, 'fade');
  h.change(true);
  assert.equal(h.options().animation, 'none');
  h.tabs.unmount();
  assert.equal(h.listening(), false);
});

test('late preference read cannot override a newer reduced-motion event', async () => {
  const h = setup();
  h.options();
  h.change(true);
  h.setting.resolve(false);
  await tick();
  assert.equal(h.options().animation, 'none');
  h.tabs.unmount();
});

test('the highlight tracks each destination, interrupts glides and snaps for reduced motion', () => {
  const { react, mount } = hookRuntime();
  const calls = [];
  const Animated = {
    View: 'Animated.View',
    Value: class { constructor(n) { this.n = n; } setValue(n) { this.n = n; calls.push(['snap', n]); } },
    multiply: (position, size) => position.n * size,
    timing: (position, options) => ({
      start() { calls.push(['move', options.toValue, options.useNativeDriver]); position.n = options.toValue; },
      stop() { calls.push(['stop']); },
    }),
  };
  const load = loader({ react, zustand, 'react-native': { ...native, Animated, I18nManager: { isRTL: false } } });
  const props = { ...setup().options('Profile').tabBarBackground().props };
  assert.equal(props.index, 3);
  assert.equal(props.count, 4);
  const view = mount(load('components/ui/TabGlass').default, props);
  const measure = width => all(view.render(), 'View').find(v => v.props.onLayout)
    .props.onLayout({ nativeEvent: { layout: { width } } });
  const offset = () => all(view.render(), 'Animated.View')[0].props.style[1].transform[0].translateX;
  measure(320);
  assert.equal(offset(), 240);
  measure(400);
  assert.equal(offset(), 300);
  props.animate = true;
  props.index = 1;
  view.render();
  props.index = 2;
  view.render();
  props.animate = false;
  props.index = 0;
  view.render();
  assert.deepEqual(calls, [['snap', 3], ['move', 1, true], ['stop'], ['move', 2, true], ['stop'], ['snap', 0]]);
  assert.equal(offset(), 0);
  view.unmount();
});

test('three owner and five barber destinations share ivory navigation and keep their own slots', () => {
  for (const routes of [
    { Hub: 'grid', Profile: 'person', Staff: 'people' },
    { Dashboard: { icon: 'grid' }, Appointments: { icon: 'calendar' }, Schedule: { icon: 'time' },
      Profile: { icon: 'person' }, Inbox: { icon: 'chatbubble' } },
  ]) {
    const h = setup(routes);
    Object.keys(routes).forEach((name, index) => {
      const options = h.options(name);
      const glass = options.tabBarBackground().props;
      assert.equal(glass.count, Object.keys(routes).length);
      assert.equal(glass.index, index);
      assert.equal(options.tabBarStyle.backgroundColor, '#F5F0E8');
      const icon = options.tabBarIcon({ focused: true }).props;
      assert.equal(icon.name, routes[name].icon || routes[name]);
      assert.equal(icon.sliding, true);
    });
    if (routes.Inbox) assert.equal(h.options('Inbox', 'ChatScreen').tabBarStyle.display, 'none');
    h.tabs.unmount();
  }
});
