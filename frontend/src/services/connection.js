// Watches whether Trimly can actually be reached, without a native module.
// "Connected to Wi-Fi" is not enough: the answer comes from real requests.
//
//   online   – the server answers quickly
//   unstable – slow, one failed check, or the internet works but the server does not
//   offline  – two checks in a row reached neither the server nor the internet
import { API_CONFIG } from '../constants/config';

export const TIMINGS = {
  timeout: 5000, // one probe
  slow: 2500, // a slower answer means a weak connection
  online: 20000, // idle heartbeat; real traffic postpones it
  confirm: 2000, // second check before calling it offline
  unstable: 6000,
  offline: 5000,
};

// A tiny public endpoint that answers 204. A captive portal answers something else.
const INTERNET_CHECK_URL = 'https://clients3.google.com/generate_204';

const timedFetch = async (url, timeout) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    return await fetch(url, { signal: controller.signal, cache: 'no-store' });
  } finally {
    clearTimeout(timer);
  }
};

const probeServer = async () => {
  try {
    const response = await timedFetch(API_CONFIG.BASE_URL + '/api/v1/health', TIMINGS.timeout);
    return response.ok;
  } catch {
    return false;
  }
};

const probeInternet = async () => {
  try {
    return (await timedFetch(INTERNET_CHECK_URL, TIMINGS.timeout)).status === 204;
  } catch {
    return false;
  }
};

export function createConnectionMonitor({
  server = probeServer,
  internet = probeInternet,
  now = Date.now,
  schedule = setTimeout,
  cancel = clearTimeout,
} = {}) {
  let snapshot = { status: 'online', reason: null, checking: false };
  const listeners = new Set();
  let running = false;
  let inFlight = null;
  let timer = null;
  let failures = 0;
  // Counts answers from real requests, so a slow failing probe cannot overrule a newer success.
  let answers = 0;

  // Listeners hear about real changes only, so screens do not re-render on every check.
  const publish = change => {
    const next = { ...snapshot, ...change };
    if (Object.keys(next).every(key => next[key] === snapshot[key])) return;
    snapshot = next;
    listeners.forEach(listener => listener());
  };

  const plan = delay => {
    if (timer) cancel(timer);
    timer = running ? schedule(check, delay) : null;
  };

  const settle = (status, reason, delay) => {
    publish({ status, reason, checking: false });
    plan(delay);
  };

  const run = async () => {
    const before = answers;
    if (snapshot.status !== 'online') publish({ checking: true });
    const started = now();
    if (await server()) {
      failures = 0;
      return now() - started > TIMINGS.slow
        ? settle('unstable', 'slow', TIMINGS.unstable)
        : settle('online', null, TIMINGS.online);
    }
    const hasInternet = await internet();
    if (answers !== before) return publish({ checking: false });
    if (hasInternet) {
      failures = 0;
      return settle('unstable', 'server', TIMINGS.unstable);
    }
    failures += 1;
    if (failures >= 2) return settle('offline', null, TIMINGS.offline);
    return settle('unstable', 'weak', TIMINGS.confirm);
  };

  // One check at a time, however many callers ask.
  function check() {
    if (!running) return Promise.resolve();
    if (!inFlight) inFlight = run().finally(() => { inFlight = null; });
    return inFlight;
  }

  return {
    subscribe: listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    check,
    start: () => {
      if (running) return;
      running = true;
      check();
    },
    // In the background nothing is checked.
    stop: () => {
      running = false;
      if (timer) cancel(timer);
      timer = null;
    },
    // Called by the API client. These never send or repeat a request of the app's own.
    reportSuccess: () => {
      if (!running) return;
      answers += 1;
      failures = 0;
      settle('online', null, TIMINGS.online);
    },
    reportFailure: () => { check(); },
  };
}

// True when the server never gave a real answer, so nothing is known about the session.
export const isUnreachable = error => {
  if (error?.unreachable) return true;
  if (!error?.isAxiosError) return false;
  const status = error.response?.status;
  return !status || status === 429 || status >= 500;
};

const monitor = createConnectionMonitor();

// Resolves when it is worth trying again: after a short pause, and not while offline.
export const untilReachable = async (pause = 4000) => {
  do {
    await new Promise(resolve => setTimeout(resolve, pause));
  } while (monitor.getSnapshot().status === 'offline');
};

export default monitor;
