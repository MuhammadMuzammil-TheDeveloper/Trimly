const test = require('node:test');
const assert = require('node:assert/strict');
const { loader, hookRuntime, native, all, text } = require('./support/ui.cjs');

test('each mounted demo payment form keeps its own errors, formatting and reset', () => {
  const { mount, react } = hookRuntime();
  const useForm = loader({ react })('hooks/usePaymentForm').default;
  const first = mount(useForm), second = mount(useForm);
  assert.equal(first.render().validate(), false);
  assert.equal(Object.keys(first.render().errors).length, 4);
  const { edit } = first.render();
  edit('cardholder')('Test User');
  edit('cardNumber')('4242-4242-4242-4242');
  edit('expiry')('1299');
  edit('cvv')('1a23');
  const form = first.render();
  assert.equal(form.values.cardNumber, '4242 4242 4242 4242');
  assert.equal(form.values.expiry, '12/99');
  assert.equal(form.values.cvv, '123');
  assert.equal(form.validate(), true);
  assert.equal(second.render().values.cardNumber, '');
  assert.deepEqual(second.render().errors, {});
  form.clear();
  assert.deepEqual(first.render().values, second.render().values);
  assert.deepEqual(first.render().errors, {});
});

test('compact and standard payment fields keep accessible labels and hide CVV', () => {
  const { mount, react } = hookRuntime();
  const load = loader({ react, 'react-native': native });
  const form = mount(load('hooks/usePaymentForm').default).render();
  const Fields = load('components/Customer/PaymentFields').default;
  for (const compact of [true, false]) {
    const fields = all(Fields({ form, compact }), 'Field');
    const inputs = fields.map(f => all(f.type(f.props), 'TextInput')[0].props);
    assert.deepEqual(inputs.map(i => i.accessibilityLabel), ['Cardholder name', 'Card number', 'Expiry', 'CVV']);
    assert.equal(inputs[3].secureTextEntry, true);
    assert.deepEqual(inputs.slice(1).map(i => i.maxLength), [19, 5, 4]);
  }
});

test('owner appointment labels support nested and flat rows and preserve date styles', () => {
  const u = loader()('utils/ownerAppointments');
  assert.equal(u.getCustomerName({ customer: { name: 'Ali' } }), 'Ali');
  assert.equal(u.getBarberName({ barberName: 'Amir' }), 'Amir');
  assert.equal(u.getServiceName({ services: [{ name: 'Cut' }, { title: 'Trim' }] }), 'Cut, Trim');
  assert.equal(u.formatDate(null), 'Date unavailable');
  assert.equal(u.formatTime('14:30'), '14:30');
  const date = new Date(2026, 11, 26);
  for (const length of ['short', 'long']) {
    assert.equal(u.formatDate(date, length), date.toLocaleDateString([], {
      weekday: length, day: 'numeric', month: length, year: 'numeric',
    }));
  }
});

test('owner status keeps its original label and groups equivalent states', () => {
  const { react } = hookRuntime();
  const badge = loader({ react, 'react-native': native })('components/Owner/AppointmentStatus').default;
  const background = status => badge({ status }).props.style[1].backgroundColor;
  assert.equal(text(badge({})), 'Unknown');
  assert.equal(text(badge({ status: 'REJECTED' })), 'REJECTED');
  assert.equal(background('confirmed'), background('ACCEPTED'));
  assert.equal(background('CANCELLED'), background('REJECTED'));
  assert.notEqual(background('CONFIRMED'), background('PENDING'));
});

test('a pending decision belongs to one account and salon across a token refresh', () => {
  const auth = { user: { _id: 'owner' }, token: 'a' };
  const salon = { selectedId: 'first' };
  const scope = loader({
    'store/useAuthStore': { getState: () => auth },
    'store/useOwnerSalonStore': { __esModule: true, default: { getState: () => salon }, activeSalonId: s => s.selectedId },
  })('store/ownerScope');
  const start = scope.scopeNow();
  auth.token = 'b';
  assert.equal(scope.sameScope(start, scope.scopeNow()), true);
  salon.selectedId = 'second';
  assert.equal(scope.sameScope(start, scope.scopeNow()), false);
  salon.selectedId = 'first';
  auth.user = { _id: 'another' };
  assert.equal(scope.sameScope(start, scope.scopeNow()), false);
});

test('display helpers preserve prefixes and device formatting', () => {
  const money = loader()('utils/formatMoney');
  assert.equal(money.localRupees(1250), 'Rs. ' + (1250).toLocaleString());
  assert.equal(money.rupees(1250), 'Rs ' + (1250).toLocaleString('en-PK'));
  assert.equal(money.pkr(1250), 'PKR ' + (1250).toLocaleString('en-PK'));
});

test('request headers are isolated between callers', () => {
  const config = loader()('services/authConfig').default;
  const first = config('one');
  first.headers.extra = 'custom';
  assert.deepEqual(config('two'), { headers: { Authorization: 'Bearer two' } });
});
