const test = require('node:test');
const assert = require('node:assert/strict');
const ui = require('./support/ui.cjs');

const { loader, expand, text, pressText, labelled, native, hookRuntime, settle, base, zustand } = ui;

const { homeFor } = loader(base)('utils/roleMode');
const SALON = '1'.repeat(24);

test('the app opens on the remembered side, only when the account has that role', () => {
  const both = ['SALON_OWNER', 'BARBER'];
  assert.equal(homeFor(both, null), 'Owner');
  assert.equal(homeFor(both, 'Barber'), 'Barber');
  assert.equal(homeFor(both, 'Owner'), 'Owner');
  assert.equal(homeFor(['SALON_OWNER'], 'Barber'), 'Owner');
  assert.equal(homeFor(['BARBER'], 'Owner'), 'Barber');
  assert.equal(homeFor(['CUSTOMER'], 'Barber'), 'Customer');
  assert.equal(homeFor(undefined, undefined), 'Customer');
});

function card(roles, reply) {
  const { mount, react } = hookRuntime();
  const state = { user: { _id: 'A', roles }, token: 'tok', updateUser(data) { state.user = { ...state.user, ...data }; },
    refreshSession: async () => ({ success: true }) };
  const store = Object.assign(select => select(state), { getState: () => state });
  const alerts = [], posts = [], switches = [], socket = [];
  const load = loader({ ...base, react,
    'react-native': { ...native, Alert: { alert: (...args) => alerts.push(args) } },
    'store/useAuthStore': { __esModule: true, default: store },
    'services/api': { __esModule: true, default: { post: async (url, body) => { posts.push([url, body]); return reply(); } } },
    'services/roleMode': { switchMode: (account, mode) => switches.push([account, mode]) },
    'services/barberSocket': { getBarberSocket: () => ({ disconnect: () => socket.push('off'), connect: () => socket.push('on') }) },
  });
  const view = mount(load('components/Owner/BarberModeCard').default, { branchId: SALON, salonName: 'Gulshan' });
  const tree = async () => expand(await settle(view), []);
  return { tree, state, alerts, posts, switches, socket };
}

test('an owner becomes a barber only after confirming, and the role and live alerts are refreshed', async () => {
  const c = card(['SALON_OWNER'], () => ({ data: { success: true,
    data: { branchId: SALON, barberProfileId: '2'.repeat(24), roles: ['SALON_OWNER', 'BARBER'] } } }));
  const button = labelled(await c.tree(), /^I also work as a barber$/);
  button.props.onPress();
  assert.equal(c.posts.length, 0, 'asks first');
  c.alerts[0][2].find(b => b.text === 'Yes, add me').onPress();
  const after = await c.tree();
  assert.deepEqual(c.posts, [['/api/owner/barber-mode', { branchId: SALON }]]);
  assert.deepEqual(c.state.user.roles, ['SALON_OWNER', 'BARBER']);
  assert.deepEqual(c.socket, ['off', 'on']);
  assert.match(text(after), /Switch to Barber/);
});

test('an owner who is already a barber switches sides without any request', async () => {
  const c = card(['SALON_OWNER', 'BARBER'], () => { throw new Error('no request expected'); });
  labelled(await c.tree(), /^Switch to Barber$/).props.onPress();
  assert.deepEqual(c.switches, [['A', 'Barber']]);
  assert.equal(c.posts.length, 0);
});

test('a refusal is shown and the role is not added', async () => {
  const c = card(['SALON_OWNER'], () => { throw Object.assign(new Error('x'), { response: { data: { error: {
    code: 'ALREADY_IN_SALON', message: 'You already work as a barber in another salon' } } } }); });
  labelled(await c.tree(), /^I also work as a barber$/).props.onPress();
  c.alerts[0][2].find(b => b.text === 'Yes, add me').onPress();
  assert.match(text(await c.tree()), /another salon/);
  assert.deepEqual(c.state.user.roles, ['SALON_OWNER']);
});

test('a notice with no named role opens the right side for an owner-barber', () => {
  const { routeForNotice } = loader(base)('utils/noticeRoute');
  const me = 'a'.repeat(24), booking = 'b'.repeat(24);
  const notice = type => ({ type, userId: me, bookingId: booking });
  const both = ['SALON_OWNER', 'BARBER'];
  for (const type of ['BOOKING_REQUEST', 'OFF_PEAK_REQUEST', 'BOOKING_CANCELLED']) {
    const [root, params] = routeForNotice(notice(type), both, me);
    assert.deepEqual([root, params.screen], ['Barber', 'BookingRequestDetails'], type);
  }
  assert.equal(routeForNotice(notice('RESCHEDULE_ACCEPTED'), both, me)[0], 'Barber');
  assert.equal(routeForNotice(notice('SUBSTITUTE_NEEDED'), both, me)[0], 'Owner');
  assert.equal(routeForNotice(notice('OWNER_BOOKING_CANCELLED'), both, me)[0], 'Owner');
  // Unknown types and other role mixes stay as before: no guessed appointment.
  assert.equal(routeForNotice(notice('SOMETHING_ELSE'), both, me), null);
  assert.equal(routeForNotice(notice('BOOKING_REQUEST'), ['CUSTOMER', 'BARBER'], me), null);
});
