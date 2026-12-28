const test = require('node:test');
const assert = require('node:assert/strict');
const { loader, hookRuntime } = require('./support/ui.cjs');
const { appointmentTabs, chronological, breakState, slotKind, secondsLeft, isOverdue,
  getServicesText, getDuration } = loader()('utils/barberSchedule');

test('the schedule and appointment tabs preserve store order and sort in their own directions', () => {
  const rows = Object.freeze(['COMPLETED', 'IN_PROGRESS', 'CONFIRMED', 'COMPLETED',
    'REJECTED', 'PENDING_BARBER', 'CANCELLED', 'PENDING_CUSTOMER', 'PENDING', 'EXPIRED',
    'PENDING_BARBER_APPROVAL'].map((status, i) => ({ status, startTime: 20 - i })));
  const tabs = appointmentTabs(rows);
  assert.deepEqual(tabs.upcoming, [rows[10], rows[2], rows[1]]);
  assert.deepEqual(tabs.completed, [rows[0], rows[3]]);
  assert.deepEqual(chronological(rows), [...rows].reverse());
});

test('break times include the start and exclude the end, even without a timeline', () => {
  const pause = { startTime: '12:00', endTime: '12:30' };
  assert.deepEqual(breakState(pause, null, '12:00'), { onBreak: true, canBreak: true });
  assert.deepEqual(breakState(pause, null, '12:30'), { onBreak: false, canBreak: false });
  assert.equal(breakState(null, { isWorkingDay: true }, '12:45').canBreak, true);
});

test('a booking reference overrides availability in the timeline', () => {
  assert.equal(slotKind({ status: 'available' }), 'AVAILABLE');
  assert.equal(slotKind({ status: 'AVAILABLE', bookingId: 'a' }), 'BOOKED');
  assert.equal(slotKind({ status: 'held' }), 'BOOKED');
  assert.equal(slotKind({ status: 'BREAK' }), 'OTHER');
});

test('requests count down in whole seconds and overdue visits must be confirmed', () => {
  assert.equal(secondsLeft(2001, 1000), 2);
  assert.equal(secondsLeft(1000, 1000), 0);
  assert.equal(secondsLeft('invalid', 1000), 0);
  assert.equal(isOverdue({ status: 'CONFIRMED', startTime: 1000 }, 1000), false);
  assert.equal(isOverdue({ status: 'CONFIRMED', startTime: 1000 }, 1001), true);
  assert.equal(isOverdue({ status: 'IN_PROGRESS', startTime: 1000 }, 1001), false);
});

test('service display supports both single and multiple services', () => {
  const item = { services: [{ name: 'Cut', durationMinutes: 30 }, { name: 'Trim', durationMinutes: 10 }] };
  assert.equal(getServicesText(item), 'Cut, Trim');
  assert.equal(getDuration(item), 40);
  assert.equal(getDuration({ ...item, durationMinutes: 45 }), 45);
  assert.equal(getServicesText({ service: { name: 'Trim' } }), 'Trim');
});

test('the list keeps request review, service and appointment details routes separate', async () => {
  const { react, mount } = hookRuntime();
  const calls = [];
  let reads = 0;
  const hook = loader({ react, 'store/useBarberAppointmentsStore': () => ({
    appointments: [], fetchAppointments: async () => { reads++; },
  }) })('hooks/useBarberAppointments').default;
  const view = mount(hook, { navigate: (...args) => calls.push(args) });
  const state = view.render();
  await state.onRefresh();
  assert.equal(reads, 2);
  assert.equal(view.render().refreshing, false);
  const start = { _id: 'a', status: 'CONFIRMED' };
  const resume = { _id: 'b', status: 'IN_PROGRESS' };
  state.openAction({ _id: 'c', status: 'PENDING_BARBER_APPROVAL' });
  state.openAction(start);
  state.openAction(resume);
  state.openAction({ _id: 'd', status: 'CANCELLED' });
  state.openDetails('d');
  assert.deepEqual(calls, [
    ['BookingRequestDetails', { bookingId: 'c' }],
    ['ServiceInProgress', { booking: start }],
    ['ServiceInProgress', { booking: resume }],
    ['AppointmentDetails', { appointmentId: 'd' }],
  ]);
});
