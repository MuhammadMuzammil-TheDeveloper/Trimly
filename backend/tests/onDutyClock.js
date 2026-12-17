import { beforeEach, afterEach, jest } from "@jest/globals";

// The booking flow depends on whether the barber is on duty right now, so
// suites about the normal flow pin the clock to 10:00 Asia/Karachi today.
const today = new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString().slice(0, 10);

beforeEach(() => {
  jest.useFakeTimers({
    now: new Date(`${today}T05:00:00.000Z`),
    doNotFake: [
      "hrtime",
      "nextTick",
      "performance",
      "queueMicrotask",
      "setImmediate",
      "clearImmediate",
      "setInterval",
      "clearInterval",
      "setTimeout",
      "clearTimeout",
    ],
  });
});

afterEach(() => {
  jest.useRealTimers();
});
