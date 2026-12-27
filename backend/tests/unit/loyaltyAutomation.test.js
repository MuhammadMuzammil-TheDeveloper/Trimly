// M7 loyalty confirmation through n8n (P4-44): stored event, signed send to
// n8n, signed callback, no duplicates, no points from automation.
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, jest } from "@jest/globals";
import express from "express";
import mongoose from "mongoose";
import "../../model/branchModel.js";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import LoyaltyEntry from "../../model/loyaltyEntryModel.js";
import Notification from "../../model/notificationModel.js";
import AutomationEvent from "../../model/automationEventModel.js";
import { completeService } from "../../services/barber/barberOperationService.js";
import {
  deliverDueEvents,
  deliverEventNow,
  reconcileEvents,
  recordLoyaltyCredited,
} from "../../services/automation/automationEventService.js";
import { isValidSignature, signBody } from "../../services/automation/automationSigner.js";
import internalAutomationRoute from "../../route/internalAutomationRoute.js";

const id = () => new mongoose.Types.ObjectId();
const customerId = id();
const barberId = id();

const SECRETS = {
  M7_LOYALTY_ENABLED: "true",
  N8N_LOYALTY_WEBHOOK_URL: "http://n8n.test/webhook/trimly/loyalty-earned",
  M7_WEBHOOK_SECRET: "to-n8n-secret",
  M7_SHARED_SECRET: "shared-header-secret",
  M7_CALLBACK_SECRET: "from-n8n-secret",
  M7_SERVICE_TOKEN: "service-token-123",
};

const realFetch = global.fetch;
let server;
let base;
let status;

beforeAll(async () => {
  await LoyaltyEntry.init();
  await Notification.init();
  await AutomationEvent.init();
  const app = express();
  app.use("/api/internal/m7", internalAutomationRoute);
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(async () => {
  Object.assign(process.env, SECRETS);
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
  const docs = await Status.insertMany([
    ...["CONFIRMED", "IN_PROGRESS", "COMPLETED", "NO_SHOW", "CANCELLED"].map((name) => ({ name, type: "BOOKING" })),
    { name: "SUCCESS", type: "PAYMENT" },
  ]);
  status = Object.fromEntries(docs.filter((s) => s.type === "BOOKING").map((s) => [s.name, s]));
});

afterEach(() => {
  global.fetch = realFetch;
  for (const key of [...Object.keys(SECRETS), "M7_RECONCILE_FROM"]) delete process.env[key];
  jest.restoreAllMocks();
});

const startIn = (minutes) => {
  const pkt = new Date(Date.now() + minutes * 60000 + 5 * 3600000);
  const hh = String(pkt.getUTCHours()).padStart(2, "0");
  const mm = String(pkt.getUTCMinutes()).padStart(2, "0");
  return { bookingDate: new Date(`${pkt.toISOString().slice(0, 10)}T00:00:00.000Z`), startTime: `${hh}:${mm}`, endTime: `${hh}:${mm}` };
};

const inProgress = () =>
  Booking.create({
    appointmentCode: `TRM-${Math.random().toString(36).slice(2, 10)}`,
    customerId, barberId, branchId: id(), statusId: status.IN_PROGRESS._id,
    ...startIn(-30),
    services: [{ serviceId: id(), name: "Haircut", price: 800, durationMinutes: 30 }],
    totalAmount: 800, depositAmount: 240, isActive: true,
  });

const completed = async (customerPaid = true) => {
  const booking = await inProgress();
  await completeService(barberId, booking._id, { customerPaid });
  return booking;
};

const callDispatch = (body, { token = SECRETS.M7_SERVICE_TOKEN, secret = SECRETS.M7_CALLBACK_SECRET, timestamp = Date.now(), raw } = {}) => {
  const text = raw ?? JSON.stringify(body);
  return realFetch(`${base}/api/internal/m7/dispatch`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
      "x-trimly-timestamp": String(timestamp),
      "x-trimly-signature": signBody(secret, timestamp, text),
    },
    body: text,
  });
};
const eventOf = (booking) => `loyalty-credited:${booking._id}`;
const answer = async (response) => (await response.json());

describe("recording the event on completion", () => {
  it("stores one LOYALTY_CREDITED event when points were awarded (and not twice)", async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error("offline"));
    const booking = await completed();
    await completeService(barberId, booking._id, { customerPaid: true });

    const events = await AutomationEvent.find({});
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      eventId: eventOf(booking), type: "LOYALTY_CREDITED", version: 1, delayMinutes: 0,
    });
    expect(String(events[0].bookingId)).toBe(String(booking._id));
  });

  it("stores nothing for an unpaid visit (no points)", async () => {
    await completed(false);
    expect(await AutomationEvent.countDocuments({})).toBe(0);
  });

  it("does nothing while the feature is off, and keeps the legacy message", async () => {
    process.env.M7_LOYALTY_ENABLED = "false";
    await completed();
    expect(await AutomationEvent.countDocuments({})).toBe(0);
    const done = await Notification.findOne({ type: "BOOKING_COMPLETED" });
    expect(done.message).toMatch(/You earned 8 loyalty points/);
  });

  it("makes the completed message generic when the feature is on", async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error("offline"));
    await completed();
    const done = await Notification.findOne({ type: "BOOKING_COMPLETED" });
    expect(done.message).toBe("Thank you for visiting. Your visit is completed.");
    expect(done.message).not.toMatch(/points/);
  });
});

describe("sending to n8n", () => {
  const storedEvent = async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error("offline"));
    const booking = await completed();
    await AutomationEvent.updateOne({}, { $set: { deliveryStatus: "PENDING", attempts: 0, nextAttemptAt: new Date(), lastError: null } });
    return booking;
  };

  it("posts a signed body with only ids and times, and marks it ACKED", async () => {
    const booking = await storedEvent();
    global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 202 });

    expect(await deliverEventNow(eventOf(booking))).toBe("ACKED");

    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe(SECRETS.N8N_LOYALTY_WEBHOOK_URL);
    const sent = JSON.parse(options.body);
    expect(Object.keys(sent).sort()).toEqual(["bookingId", "delayMinutes", "eventId", "occurredAt", "type", "version"]);
    expect(JSON.stringify({ ...sent, eventId: 0, bookingId: 0, occurredAt: 0 })).not.toMatch(/800|240|points|phone|email|token/i);
    const headers = options.headers;
    expect(headers["x-trimly-shared-secret"]).toBe(SECRETS.M7_SHARED_SECRET);
    expect(isValidSignature(SECRETS.M7_WEBHOOK_SECRET, headers["x-trimly-timestamp"], options.body, headers["x-trimly-signature"], 60000)).toBe(true);
    expect(isValidSignature("another-secret", headers["x-trimly-timestamp"], options.body, headers["x-trimly-signature"], 60000)).toBe(false);
    expect(await AutomationEvent.findOne({ eventId: eventOf(booking) })).toMatchObject({ deliveryStatus: "ACKED", attempts: 1 });
  });

  it("retries a failed send later, and gives up after the first attempt plus three retries", async () => {
    const booking = await storedEvent();
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 503 });

    expect(await deliverEventNow(eventOf(booking))).toBe("RETRY");
    let event = await AutomationEvent.findOne({ eventId: eventOf(booking) });
    expect(event).toMatchObject({ deliveryStatus: "PENDING", attempts: 1, lastError: "N8N_HTTP_503" });
    expect(event.nextAttemptAt.getTime()).toBeGreaterThan(Date.now());
    // Not due yet: the sweep leaves it alone.
    expect(await deliverDueEvents()).toBe(0);

    for (const expected of ["RETRY", "RETRY", "FAILED"]) {
      await AutomationEvent.updateOne({}, { $set: { nextAttemptAt: new Date(Date.now() - 1000) } });
      expect(await deliverEventNow(eventOf(booking))).toBe(expected);
    }
    event = await AutomationEvent.findOne({ eventId: eventOf(booking) });
    expect(event).toMatchObject({ deliveryStatus: "FAILED", attempts: 4 });
    expect(global.fetch).toHaveBeenCalledTimes(4);
  });

  it("never fails the completion when n8n is down", async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error("ECONNREFUSED"));
    const booking = await inProgress();
    await expect(completeService(barberId, booking._id, { customerPaid: true })).resolves.toMatchObject({ status: "COMPLETED", pointsAwarded: 8 });
  });
});

describe("the callback (n8n -> backend)", () => {
  const eventFor = async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error("offline"));
    return completed();
  };
  const dispatch = async (booking, options) => callDispatch({ version: 1, eventId: eventOf(booking) }, options);

  it("sends one LOYALTY_EARNED message and answers DUPLICATE the second time", async () => {
    const booking = await eventFor();

    const first = await answer(await dispatch(booking));
    expect(first).toMatchObject({ success: true, data: { status: "SENT" } });
    const note = await Notification.findOne({ type: "LOYALTY_EARNED" });
    expect(String(note.userId)).toBe(String(customerId));
    expect(note).toMatchObject({ title: "Loyalty points added", status: "SENT" });
    expect(note.data).toMatchObject({ bookingId: String(booking._id), pointsAwarded: 8, recipientRole: "CUSTOMER" });
    // No balance or amount in the text.
    expect(note.message).not.toMatch(/\d/);

    const second = await answer(await dispatch(booking));
    expect(second.data.status).toBe("DUPLICATE");
    expect(await Notification.countDocuments({ type: "LOYALTY_EARNED" })).toBe(1);
    expect(await AutomationEvent.findOne({ eventId: eventOf(booking) })).toMatchObject({ processedStatus: "SENT" });
  });

  it("two parallel callbacks still send one message", async () => {
    const booking = await eventFor();
    const results = await Promise.all([dispatch(booking), dispatch(booking), dispatch(booking)].map(async (p) => answer(await p)));
    expect(results.map((r) => r.data.status).sort()).toEqual(["DUPLICATE", "DUPLICATE", "SENT"]);
    expect(await Notification.countDocuments({ type: "LOYALTY_EARNED" })).toBe(1);
  });

  it("never changes the points (the ledger is the only source)", async () => {
    const booking = await eventFor();
    const before = await LoyaltyEntry.find({}).lean();
    await dispatch(booking);
    await dispatch(booking);
    expect(await LoyaltyEntry.find({}).lean()).toEqual(before);
  });

  it("skips when the booking is no longer completed or the visit is unpaid", async () => {
    const booking = await eventFor();
    await Booking.updateOne({ _id: booking._id }, { $set: { statusId: status.CANCELLED._id } });
    expect((await answer(await dispatch(booking))).data).toMatchObject({ status: "SKIPPED", reason: "BOOKING_NOT_COMPLETED" });

    const unpaid = await eventFor();
    await Booking.updateOne({ _id: unpaid._id }, { $set: { remainingPaid: false } });
    expect((await answer(await dispatch(unpaid))).data).toMatchObject({ status: "SKIPPED", reason: "VISIT_UNPAID" });
    expect(await Notification.countDocuments({ type: "LOYALTY_EARNED" })).toBe(0);
  });

  it("skips when the ledger has no positive EARN row", async () => {
    const booking = await eventFor();
    await LoyaltyEntry.deleteOne({ key: `earn:${booking._id}` });
    expect((await answer(await dispatch(booking))).data).toMatchObject({ status: "SKIPPED", reason: "NO_POINTS_CREDITED" });
  });

  it("waits for the original time when called early (the call time does not reset it)", async () => {
    const booking = await eventFor();
    await AutomationEvent.updateOne({}, { $set: { delayMinutes: 120 } });
    const early = await answer(await dispatch(booking));
    expect(early.data.status).toBe("TOO_EARLY");
    expect(await Notification.countDocuments({ type: "LOYALTY_EARNED" })).toBe(0);
    await AutomationEvent.updateOne({}, { $set: { occurredAt: new Date(Date.now() - 121 * 60000) } });
    expect((await answer(await dispatch(booking))).data.status).toBe("SENT");
  });

  it("rejects unknown events, bad bodies, and the wrong service token, secret, time or body", async () => {
    const booking = await eventFor();
    const unknown = await callDispatch({ version: 1, eventId: "loyalty-credited:nope" });
    expect(unknown.status).toBe(404);
    expect((await answer(unknown)).error.code).toBe("EVENT_NOT_FOUND");

    expect((await callDispatch({ version: 2, eventId: eventOf(booking) })).status).toBe(400);
    expect((await callDispatch({ eventId: eventOf(booking), extra: 1 })).status).toBe(400);
    expect((await callDispatch(null, { raw: "not json" })).status).toBe(400);

    const wrongToken = await dispatch(booking, { token: "nope" });
    expect(wrongToken.status).toBe(401);
    expect((await answer(wrongToken)).error.code).toBe("INVALID_SERVICE_TOKEN");
    expect((await dispatch(booking, { secret: "wrong-secret" })).status).toBe(401);
    expect((await dispatch(booking, { timestamp: Date.now() - 10 * 60 * 1000 })).status).toBe(401);

    // A body changed after signing.
    const timestamp = Date.now();
    const signed = JSON.stringify({ version: 1, eventId: eventOf(booking) });
    const tampered = await realFetch(`${base}/api/internal/m7/dispatch`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${SECRETS.M7_SERVICE_TOKEN}`,
        "x-trimly-timestamp": String(timestamp),
        "x-trimly-signature": signBody(SECRETS.M7_CALLBACK_SECRET, timestamp, signed),
      },
      body: JSON.stringify({ version: 1, eventId: "loyalty-credited:other" }),
    });
    expect(tampered.status).toBe(401);
    expect(await Notification.countDocuments({ type: "LOYALTY_EARNED" })).toBe(0);
  });

  it("refuses everything while the secrets are not configured", async () => {
    const booking = await eventFor();
    delete process.env.M7_SERVICE_TOKEN;
    expect((await dispatch(booking)).status).toBe(503);
  });
});

describe("reconcile", () => {
  it("creates an event for an EARN row after the rollout date and ignores older rows", async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error("offline"));
    process.env.M7_LOYALTY_ENABLED = "false";
    const oldVisit = await completed();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const cutoff = new Date();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const newVisit = await completed();
    process.env.M7_LOYALTY_ENABLED = "true";
    process.env.M7_RECONCILE_FROM = cutoff.toISOString();
    expect(await AutomationEvent.countDocuments({})).toBe(0);

    expect(await reconcileEvents()).toMatchObject({ created: 1 });

    const events = await AutomationEvent.find({});
    expect(events.map((e) => e.eventId)).toEqual([eventOf(newVisit)]);
    expect(events.map((e) => e.eventId)).not.toContain(eventOf(oldVisit));
    // Running it again adds nothing.
    expect(await reconcileEvents()).toMatchObject({ created: 0 });
  });

  it("sends an acknowledged event again when n8n never called back", async () => {
    const booking = await completed();
    await AutomationEvent.updateOne({}, { $set: { deliveryStatus: "ACKED", attempts: 1, ackedAt: new Date(Date.now() - 20 * 60000), dueAt: new Date(Date.now() - 25 * 60000) } });

    expect(await reconcileEvents()).toMatchObject({ requeued: 1 });
    expect(await AutomationEvent.findOne({ eventId: eventOf(booking) })).toMatchObject({ deliveryStatus: "PENDING" });
  });

  it("does nothing while the feature is off", async () => {
    process.env.M7_LOYALTY_ENABLED = "false";
    expect(await reconcileEvents()).toEqual({ created: 0, requeued: 0 });
    expect(await recordLoyaltyCredited(id())).toBeNull();
  });
});
