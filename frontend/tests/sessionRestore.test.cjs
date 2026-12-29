// A saved login is only removed when the server rejects it, never because it could not be reached.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loader } = require('./support/ui.cjs');

const offline = { isAxiosError: true, message: 'Network Error' };
const status = code => ({ isAxiosError: true, response: { status: code, data: {} } });
const { isUnreachable } = loader({ 'constants/config': { API_CONFIG: {} } })('services/connection');

function setup({ profile, refresh }) {
  const saved = { authToken: 'a', refreshToken: 'r' };
  const world = { saved, waits: 0, handlers: null };
  const create = init => {
    let state;
    const set = change => { state = { ...state, ...(typeof change === 'function' ? change(state) : change) }; };
    state = init(set, () => state);
    const store = () => state;
    store.getState = () => state;
    return store;
  };
  const store = loader({
    zustand: { create },
    'expo-secure-store': {
      getItemAsync: async key => saved[key] ?? null,
      setItemAsync: async (key, value) => { saved[key] = value; },
      deleteItemAsync: async key => { delete saved[key]; },
    },
    'react-native': { Platform: { OS: 'test' } },
    'services/barberSocket': { connectBarberSocket() {}, disconnectBarberSocket() {} },
    'services/authService': { getCurrentUser: async () => profile(), refreshToken: async () => refresh() },
    'services/customerProfileService': {},
    'services/notificationService': {},
    'services/pushNotificationService': {},
    'services/api': { setAuthRefreshHandlers: handlers => { world.handlers = handlers; } },
    'services/connection': { isUnreachable, untilReachable: async () => { world.waits += 1; } },
  })('store/useAuthStore').default;
  return { world, store };
}
const answers = (...list) => () => {
  const next = list.length > 1 ? list.shift() : list[0];
  if (next.isAxiosError) throw next;
  return next;
};

test('starting without a connection keeps the login and signs in once it returns', async () => {
  const { world, store } = setup({ profile: answers(offline, status(503), { _id: '1' }) });
  await store.getState().restoreSession();
  assert.equal(world.waits, 2);
  assert.equal(world.saved.authToken, 'a');
  assert.equal(store.getState().isAuthenticated, true);
  assert.equal(store.getState().isInitializing, false);
});

test('an expired token whose refresh gets no answer is not a logout', async () => {
  const { world, store } = setup({
    profile: answers(status(401), status(401), { _id: '1' }),
    refresh: answers(offline, { accessToken: 'b' }),
  });
  await store.getState().restoreSession();
  assert.equal(world.waits, 1);
  assert.equal(world.saved.refreshToken, 'r');
  assert.equal(store.getState().token, 'b');
});

test('a session the server rejects is still removed', async () => {
  const { world, store } = setup({ profile: answers(status(401)), refresh: answers(status(401)) });
  await store.getState().restoreSession();
  assert.deepEqual(world.saved, {});
  assert.equal(store.getState().isAuthenticated, false);
  assert.equal(store.getState().isInitializing, false);
});

test('the refresh handler says whether the server was reached', async () => {
  const unreached = setup({ refresh: answers(offline) });
  await assert.rejects(unreached.world.handlers.refresh(), error => error.unreachable === true);
  const rejected = setup({ refresh: answers(status(401)) });
  await assert.rejects(rejected.world.handlers.refresh(), error => !error.unreachable);
});
