// M7 review request through n8n (P4-43): a VISIT_COMPLETED event that is due
// after the review delay, rechecked by the backend before one generic message.
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, jest } from "@jest/globals";
import express from "express";
import mongoose from "mongoose";
import "../../model/branchModel.js";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import Review from "../../model/reviewModel.js";
import Notification from "../../model/notificationModel.js";
import AutomationEvent from "../../model/automationEventModel.js";
import { completeService } from "../../services/barber/barberOperationService.js";
import { deliverEventNow, reconcileEvents } from "../../services/automation/automationEventService.js";
import { signBody } from "../../services/automation/automationSigner.js";
import { reviewFieldsFor } from "../../services/review/reviewService.js";
import internalAutomationRoute from "../../route/internalAutomationRoute.js";

const id = () => new mongoose.Types.ObjectId();
const customerId = id();
const barberId = id();
const branchId = id();

const SECRETS = {
  M7_REVIEW_ENABLED: "true",
  N8N_REVIEW_WEBHOOK_URL: "http://n8n.test/webhook/trimly/visit-completed",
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
  await Notification.init();
  await AutomationEvent.init();
  await Review.init();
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
  global.fetch = jest.fn().mockRejectedValue(new Error("offline"));
  const docs = await Status.insertMany([
    ...["CONFIRMED", "IN_PROGRESS", "COMPLETED", "NO_SHOW", "CANCELLED"].map((name) => ({ name, type: "BOOKING" })),
    { name: "SUCCESS", type: "PAYMENT" },
  ]);
  status = Object.fromEntries(docs.filter((s) => s.type === "BOOKING").map((s) => [s.name, s]));
});

afterEach(() => {
  global.fetch = realFetch;
  for (const key of [...Object.keys(SECRETS), "M7_REVIEW_DELAY_MINUTES", "M7_LOYALTY_ENABLED"]) delete process.env[key];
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
    customerId, barberId, branchId, statusId: status.IN_PROGRESS._id,
    ...startIn(-30),
    services: [{ serviceId: id(), name: "Haircut", price: 800, durationMinutes: 30 }],
    totalAmount: 800, depositAmount: 240, isActive: true,
  });

const completed = async (customerPaid = true) => {
  const booking = await inProgress();
  await completeService(barberId, booking._id, { customerPaid });
  // Let the background send (it fails: n8n is offline) finish first.
  await new Promise((resolve) => setTimeout(resolve, 150));
  return booking;
};

const eventOf = (booking) => `visit-completed:${booking._id}`;
const dispatch = (booking) => {
  const text = JSON.stringify({ version: 1, eventId: eventOf(booking) });
  const timestamp = Date.now();
  return realFetch(`${base}/api/internal/m7/dispatch`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${SECRETS.M7_SERVICE_TOKEN}`,
      "x-trimly-timestamp": String(timestamp),
      "x-trimly-signature": signBody(SECRETS.M7_CALLBACK_SECRET, timestamp, text),
    },
    body: text,
  }).then((response) => response.json());
};
const makeDue = () =>
  AutomationEvent.updateOne({}, { $set: { occurredAt: new Date(Date.now() - 121 * 60000), dueAt: new Date(Date.now() - 60000) } });

describe("recording the event on completion", () => {
  it("stores one VISIT_COMPLETED event, due after 120 minutes, for a paid visit", async () => {
    const booking = await completed();
    await completeService(barberId, booking._id, { customerPaid: true });

    const events = await AutomationEvent.find({});
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ eventId: eventOf(booking), type: "VISIT_COMPLETED", version: 1, delayMinutes: 120 });
    expect(events[0].dueAt.getTime() - events[0].occurredAt.getTime()).toBe(120 * 60000);
  });

  it("also stores it for an unpaid visit (a review does not need points)", async () => {
    await completed(false);
    expect(await AutomationEvent.countDocuments({ type: "VISIT_COMPLETED" })).toBe(1);
  });

  it("uses the delay from M7_REVIEW_DELAY_MINUTES (demo environment)", async () => {
    process.env.M7_REVIEW_DELAY_MINUTES = "3";
    await completed();
    expect(await AutomationEvent.findOne({})).toMatchObject({ delayMinutes: 3 });
  });

  it("does nothing while the feature is off", async () => {
    process.env.M7_REVIEW_ENABLED = "false";
    await completed();
    expect(await AutomationEvent.countDocuments({})).toBe(0);
  });

  it("never fails the completion when n8n is down", async () => {
    const booking = await inProgress();
    await expect(completeService(barberId, booking._id, { customerPaid: true })).resolves.toMatchObject({ status: "COMPLETED" });
  });
});

describe("sending to n8n", () => {
  it("posts to the review webhook with the delay, and nothing private", async () => {
    const booking = await completed();
    await AutomationEvent.updateOne({}, { $set: { deliveryStatus: "PENDING", attempts: 0, nextAttemptAt: new Date() } });
    global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 202 });

    expect(await deliverEventNow(eventOf(booking))).toBe("ACKED");
    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe(SECRETS.N8N_REVIEW_WEBHOOK_URL);
    const sent = JSON.parse(options.body);
    expect(sent).toMatchObject({ type: "VISIT_COMPLETED", delayMinutes: 120, eventId: eventOf(booking) });
    expect(JSON.stringify({ ...sent, eventId: 0, bookingId: 0, occurredAt: 0 })).not.toMatch(/800|240|phone|email|token/i);
  });
});

describe("the callback (n8n -> backend)", () => {
  it("answers TOO_EARLY before the due time, then sends one generic REVIEW_REQUESTED", async () => {
    const booking = await completed();
    expect((await dispatch(booking)).data.status).toBe("TOO_EARLY");
    expect(await Notification.countDocuments({ type: "REVIEW_REQUESTED" })).toBe(0);

    await makeDue();
    const first = await dispatch(booking);
    expect(first.data.status).toBe("SENT");
    const note = await Notification.findOne({ type: "REVIEW_REQUESTED" });
    expect(String(note.userId)).toBe(String(customerId));
    expect(note.data).toMatchObject({ bookingId: String(booking._id), branchId: String(branchId), recipientRole: "CUSTOMER" });
    expect(note.title + note.message).not.toMatch(/[0-9]|TRM-/);

    expect((await dispatch(booking)).data.status).toBe("DUPLICATE");
    expect(await Notification.countDocuments({ type: "REVIEW_REQUESTED" })).toBe(1);
  });

  it("sends once for an unpaid visit too, and parallel calls make one message", async () => {
    const booking = await completed(false);
    await makeDue();
    const results = await Promise.all([dispatch(booking), dispatch(booking), dispatch(booking)]);
    expect(results.map((r) => r.data.status).sort()).toEqual(["DUPLICATE", "DUPLICATE", "SENT"]);
    expect(await Notification.countDocuments({ type: "REVIEW_REQUESTED" })).toBe(1);
  });

  it("skips when a review already exists", async () => {
    const booking = await completed();
    await Review.create({ bookingId: booking._id, customerId, barberId, branchId, rating: 5 });
    await makeDue();
    expect((await dispatch(booking)).data).toMatchObject({ status: "SKIPPED", reason: "REVIEW_EXISTS" });
    expect(await Notification.countDocuments({ type: "REVIEW_REQUESTED" })).toBe(0);
  });

  it("skips when the 14 day window is closed or the booking is no longer completed", async () => {
    const old = await completed();
    await Booking.updateOne({ _id: old._id }, { $set: { actualEndTime: new Date(Date.now() - 20 * 86400000) } });
    await makeDue();
    expect((await dispatch(old)).data).toMatchObject({ status: "SKIPPED", reason: "REVIEW_WINDOW_CLOSED" });

    const cancelled = await completed();
    await Booking.updateOne({ _id: cancelled._id }, { $set: { statusId: status.CANCELLED._id } });
    await AutomationEvent.updateOne({ eventId: eventOf(cancelled) }, { $set: { dueAt: new Date(Date.now() - 60000), occurredAt: new Date(Date.now() - 121 * 60000) } });
    expect((await dispatch(cancelled)).data).toMatchObject({ status: "SKIPPED", reason: "BOOKING_NOT_COMPLETED" });
  });

  it("skips when the review feature was switched off meanwhile", async () => {
    const booking = await completed();
    await makeDue();
    process.env.M7_REVIEW_ENABLED = "false";
    expect((await dispatch(booking)).data).toMatchObject({ status: "SKIPPED", reason: "FEATURE_DISABLED" });
  });
});

describe("sending the event again (reconcile)", () => {
  it("does not resend while n8n is still waiting for the due time", async () => {
    await completed();
    const now = new Date();
    await AutomationEvent.updateOne({}, {
      $set: { deliveryStatus: "ACKED", ackedAt: new Date(now.getTime() - 30 * 60000), dueAt: new Date(now.getTime() + 90 * 60000) },
    });
    expect((await reconcileEvents(now)).requeued).toBe(0);
    expect((await AutomationEvent.findOne({})).deliveryStatus).toBe("ACKED");
  });

  it("resends when the due time passed more than 10 minutes ago without an answer", async () => {
    await completed();
    const now = new Date();
    await AutomationEvent.updateOne({}, {
      $set: { deliveryStatus: "ACKED", ackedAt: new Date(now.getTime() - 130 * 60000), dueAt: new Date(now.getTime() - 11 * 60000) },
    });
    expect((await reconcileEvents(now)).requeued).toBe(1);
    expect((await AutomationEvent.findOne({})).deliveryStatus).toBe("PENDING");
  });
});

describe("review fields of one booking", () => {
  const completedBooking = (extra = {}) => ({
    statusId: { name: "COMPLETED" },
    actualEndTime: new Date(Date.now() - 3600000),
    ...extra,
  });

  it("lets the customer review a recent completed visit", () => {
    expect(reviewFieldsFor(completedBooking(), null)).toMatchObject({ review: null, canReview: true, canEditReview: false });
  });

  it("closes the review after 14 days and for visits that are not completed", () => {
    expect(reviewFieldsFor(completedBooking({ actualEndTime: new Date(Date.now() - 15 * 86400000) }), null).canReview).toBe(false);
    expect(reviewFieldsFor({ statusId: { name: "CONFIRMED" } }, null)).toMatchObject({ completedAt: null, canReview: false });
  });

  it("shows the review and allows editing within 24 hours", () => {
    const fields = reviewFieldsFor(completedBooking(), { _id: id(), rating: 4, comment: "ok", createdAt: new Date(), updatedAt: new Date() });
    expect(fields).toMatchObject({ canReview: false, canEditReview: true });
    expect(fields.review.rating).toBe(4);
  });
});
