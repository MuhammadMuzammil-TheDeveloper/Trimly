// The one toast queue: no duplicates, one at a time, and no technical text.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./support/ui.cjs');

const load = () => loader()('utils/toast');

test('rapid repeats show once and others wait their turn', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { toast, currentToast } = load();
  toast.success('Saved.');
  toast.success('Saved.');
  toast.error('Not sent.');
  toast.error('Not sent.');
  assert.equal(currentToast().message, 'Saved.');
  t.mock.timers.tick(2500);
  assert.equal(currentToast().type, 'error');
  t.mock.timers.tick(4000);
  assert.equal(currentToast(), null);
});

test('only understandable messages reach the user', () => {
  const { friendlyMessage, NO_INTERNET } = load();
  const fail = (status, message) => ({ isAxiosError: true, response: { status, data: { error: { message } } } });
  assert.equal(friendlyMessage(fail(409, 'Phone number is already registered'), 'x'), 'Phone number is already registered');
  assert.equal(friendlyMessage({ isAxiosError: true, message: 'Network Error' }, 'x'), NO_INTERNET);
  assert.equal(friendlyMessage('Firebase: Error (auth/network-request-failed).', 'x'), NO_INTERNET);
  assert.equal(friendlyMessage(fail(500, 'Internal server error'), 'x'), 'x');
  for (const text of ['Cast to ObjectId failed for value', 'E11000 duplicate key', 'TypeError: a is undefined',
    'Request failed with status code 404', 'SLOT_TAKEN', 'auth/invalid-verification-code']) {
    assert.equal(friendlyMessage(text, 'x'), 'x', text);
  }
});
