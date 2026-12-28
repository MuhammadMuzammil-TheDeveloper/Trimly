const test = require('node:test');
const assert = require('node:assert/strict');
const { loader, hookRuntime, deepView, base, native, zustand, all, text, labelled, pressText } = require('./support/ui.cjs');

const branch = 'a'.repeat(24);
const visit = {
  _id: 'first', status: 'CONFIRMED', appointmentCode: 'AB123', bookingDate: '2026-12-26', startTime: '16:30',
  branchId: { _id: branch, name: 'The Cut Room', address: 'Clifton' }, totalAmount: 1250,
  barberId: { name: 'Ahmed' }, services: [{ name: 'Haircut', price: 800, durationMinutes: 30 },
    { name: 'Beard trim', price: 450, durationMinutes: 15 }],
};

function setup(rows, photos = [], activeTab = 'upcoming') {
  const { react, mount } = hookRuntime();
  const routes = [], reads = [], tabs = [];
  const load = loader({ ...base, react, zustand,
    'react-native': { ...native, Animated: { View: 'View', Value: class { setValue() {} stopAnimation() {} } } },
    '@react-navigation/native': { useNavigation: () => ({ navigate: (...args) => routes.push(args) }) },
    'hooks/useMotionEnabled': () => false,
    'hooks/useSalonPhotos': ids => { reads.push(ids); return id => id === branch ? photos : []; },
    'hooks/useMyBookings': () => ({ token: 't', rows, activeTab, changeList: tab => tabs.push(tab), review: {} }),
    'store/useAuthStore': select => select({ user: { id: 'me' } }),
    'utils/noticeRoute': { accountId: user => user.id },
    'components/shared/ReviewEditor': 'Editor', 'components/shared/ReviewList': { ReviewPager: 'Pager' },
    'screens/Customer/Explore/QueueStatus': { QueueCard: 'QueueCard' },
    'screens/Customer/Bookings/CancelBooking': { __esModule: true, default: 'CancelBooking', RefundNote: 'RefundNote' },
    'services/reviewService': { reviewAction: () => null },
    'services/appointmentActions': { paymentOpen: row => row.status === 'PENDING_CUSTOMER' },
  });
  const view = deepView(load('screens/Customer/Bookings/BookingScreen').default, {}, mount);
  return { ...view, routes, reads, tabs };
}

test('the next active visit is featured once, with urgent actions on compact tickets', () => {
  const payment = { ...visit, _id: 'pay', status: 'PENDING_CUSTOMER', depositAmount: 375 };
  const h = setup([{ ...visit, _id: 'old', status: 'CANCELLED' }, visit, payment,
    { ...visit, _id: 'time', status: 'PENDING_CUSTOMER_RESCHEDULE' }]);
  const tree = h.render();
  assert.equal(text(tree).match(/View appointment/g).length, 1);
  assert.match(text(tree), /Haircut \+ Beard trim/);
  assert.match(text(tree), /Ahmed.*45 min/);
  assert.match(text(tree), /4:30 PM/);
  assert.equal(all(tree, 'QueueCard').length, 1);
  assert.equal(all(tree, 'RefundNote')[0].props.bookingId, 'old');
  pressText(tree, 'Pay Deposit - Rs. 375').props.onPress();
  pressText(tree, 'Review new time').props.onPress();
  assert.deepEqual(h.routes, [['Payment', { booking: payment, account: 'me' }],
    ['Notifications', { appointment: { bookingId: 'time', account: 'me' } }]]);
});

test('expanding and closing the ticket keeps its code, chat and cancellation on the right booking', () => {
  const h = setup([visit]);
  const initial = h.render();
  assert.doesNotMatch(text(initial), /AB123/);
  pressText(initial, 'View appointment').props.onPress();
  const open = h.render();
  assert.match(text(open), /AB123/);
  assert.equal(all(open, 'CancelBooking')[0].props.bookingId, 'first');
  pressText(open, 'Message Barber').props.onPress();
  assert.equal(h.routes[0][1].params.bookingId, 'first');
  pressText(open, 'Hide details').props.onPress();
  assert.doesNotMatch(text(h.render()), /AB123/);
});

test('only public photos are used and a broken cover keeps the name and action available', () => {
  const h = setup([{ ...visit, branchId: { ...visit.branchId, coverPhoto: 'https://example.com/private/salon' },
    barberId: { name: 'Ahmed', profilePhoto: 'https://example.com/authenticated/a' } }], ['https://example.com/public']);
  const images = all(h.render(), 'Image');
  assert.deepEqual(h.reads[0], [branch]);
  assert.deepEqual(images.map(i => i.props.source.uri), ['https://example.com/public']);
  images[0].props.onError();
  const tree = h.render();
  assert.equal(all(tree, 'Image').length, 0);
  assert.match(text(tree), /The Cut Room/);
  assert.ok(pressText(tree, 'View appointment'));
});

test('the compact past ticket opens without exposing an old code or inventing a total', () => {
  const h = setup([{ ...visit, status: 'COMPLETED', totalAmount: null }], [], 'past');
  const tree = h.render();
  assert.deepEqual(h.reads[0], []);
  assert.ok(pressText(tree, 'View Chat'));
  all(tree, 'Pressable').find(n => n.props.accessibilityHint === 'View appointment').props.onPress();
  assert.doesNotMatch(text(h.render()), /AB123/);
  assert.match(text(h.render()), /Total Unavailable/);
  labelled(tree, /^Notifications$/).props.onPress();
  assert.deepEqual(h.routes, [['Notifications']]);
  pressText(tree, 'Upcoming').props.onPress();
  assert.deepEqual(h.tabs, ['upcoming']);
});
