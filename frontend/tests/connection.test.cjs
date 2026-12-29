// The offline screen depends on these rules, so they run without a device or a network.
const test = require('node:test');
const assert = require('node:assert/strict');
const { loader, deferred } = require('./support/ui.cjs');

const { createConnectionMonitor, TIMINGS } = loader({
  'constants/config': { API_CONFIG: { BASE_URL: 'http://test.invalid' } },
})('services/connection');

function setup() {
  const world = { server: true, internet: true, latency: 100, time: 0, probes: 0, timers: new Map(), next: 1 };
  const monitor = createConnectionMonitor({
    server: async () => { world.probes += 1; world.time += world.latency; return world.server; },
    internet: async () => world.internet,
    now: () => world.time,
    schedule: (run, delay) => { const id = world.next++; world.timers.set(id, { run, delay }); return id; },
    cancel: id => world.timers.delete(id),
  });
  const changes = [];
  monitor.subscribe(() => changes.push(monitor.getSnapshot().status));
  const status = () => monitor.getSnapshot().status;
  const delays = () => [...world.timers.values()].map(t => t.delay);
  return { world, monitor, changes, status, delays };
}
const down = world => { world.server = false; world.internet = false; };

test('a healthy start shows nothing and notifies no one', async () => {
  const { monitor, changes, status, delays } = setup();
  monitor.start();
  await monitor.check();
  assert.equal(status(), 'online');
  assert.deepEqual(changes, []);
  assert.deepEqual(delays(), [TIMINGS.online]);
});

test('offline needs two failed checks in a row, then one success restores it', async () => {
  const { world, monitor, status, delays } = setup();
  monitor.start();
  await monitor.check();
  down(world);
  await monitor.check();
  assert.equal(status(), 'unstable');
  assert.deepEqual(delays(), [TIMINGS.confirm]);
  await monitor.check();
  assert.equal(status(), 'offline');
  world.server = true;
  await monitor.check();
  assert.equal(status(), 'online');
});

test('a connection that flickers never reaches the offline screen', async () => {
  const { world, monitor, changes } = setup();
  monitor.start();
  await monitor.check();
  for (let i = 0; i < 6; i += 1) {
    down(world);
    await monitor.check();
    world.server = true;
    await monitor.check();
  }
  assert.ok(!changes.includes('offline'));
});

test('a slow server, or a server that is down while the internet works, only warns', async () => {
  const { world, monitor, status } = setup();
  monitor.start();
  await monitor.check();
  world.latency = TIMINGS.slow + 1;
  await monitor.check();
  assert.equal(monitor.getSnapshot().reason, 'slow');
  world.server = false;
  await monitor.check();
  await monitor.check();
  assert.equal(status(), 'unstable');
  assert.equal(monitor.getSnapshot().reason, 'server');
});

test('many callers share one check', async () => {
  const gate = deferred();
  let probes = 0;
  const monitor = createConnectionMonitor({
    server: () => { probes += 1; return gate.promise; }, internet: async () => true,
    schedule: () => 1, cancel: () => {},
  });
  monitor.start();
  monitor.reportFailure();
  monitor.check();
  assert.equal(probes, 1);
  gate.resolve(true);
});

test('an answer to a real request wins over an older probe that fails late', async () => {
  const gate = deferred();
  const monitor = createConnectionMonitor({
    server: () => gate.promise, internet: async () => false, schedule: () => 1, cancel: () => {},
  });
  monitor.start();
  const pending = monitor.check();
  monitor.reportSuccess();
  gate.resolve(false);
  await pending;
  assert.equal(monitor.getSnapshot().status, 'online');
});

test('in the background nothing is checked or scheduled; returning checks at once', async () => {
  const { world, monitor, delays } = setup();
  monitor.start();
  await monitor.check();
  monitor.stop();
  assert.deepEqual(delays(), []);
  const probes = world.probes;
  await monitor.check();
  monitor.reportSuccess();
  assert.equal(world.probes, probes);
  monitor.start();
  assert.equal(world.probes, probes + 1);
});
