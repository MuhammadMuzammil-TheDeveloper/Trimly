import * as automationEventRepository from "../../repository/automationEventRepository.js";
import * as bookingRepository from "../../repository/bookingRepository.js";
import * as loyaltyRepository from "../../repository/loyaltyRepository.js";
import * as notificationRepository from "../../repository/notificationRepository.js";
import * as reviewRepository from "../../repository/reviewRepository.js";
import {
  M7,
  automationSettings,
  isLoyaltyAutomationEnabled,
  isReviewAutomationEnabled,
  reviewDelayMinutes,
  reconcileFrom,
} from "../../config/automation.js";
import { signBody } from "./automationSigner.js";
import {
  notifyLoyaltyEarned,
  notifyReviewRequested,
} from "../notification/notificationService.js";
import { REVIEW_WINDOW_DAYS } from "../review/reviewService.js";

const failWith = (statusCode, code, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
};

const seconds = (n) => n * 1000;

// ======================================
// WRITING EVENTS
// ======================================

// Called right after the points were written. Never throws: the visit is
// already completed and the reconcile job finds a missed event later.
export const recordLoyaltyCredited = async (bookingId, now = new Date()) => {
  if (!isLoyaltyAutomationEnabled()) return null;
  try {
    const { event } = await automationEventRepository.createEventIfAbsent({
      eventId: `loyalty-credited:${bookingId}`,
      version: M7.VERSION,
      type: M7.EVENT_TYPES.LOYALTY_CREDITED,
      bookingId,
      occurredAt: now,
      delayMinutes: 0,
      dueAt: now,
    });
    return event;
  } catch (error) {
    console.error("M7 event write error:", error.message);
    return null;
  }
};

// P4-43: called when a visit is completed (paid or not; a review does not need
// points). The event is due after the review delay. Never throws.
export const recordVisitCompleted = async (bookingId, completedAt = new Date()) => {
  if (!isReviewAutomationEnabled()) return null;
  try {
    const delayMinutes = reviewDelayMinutes();
    const { event } = await automationEventRepository.createEventIfAbsent({
      eventId: `visit-completed:${bookingId}`,
      version: M7.VERSION,
      type: M7.EVENT_TYPES.VISIT_COMPLETED,
      bookingId,
      occurredAt: completedAt,
      delayMinutes,
      dueAt: new Date(completedAt.getTime() + delayMinutes * 60 * 1000),
    });
    return event;
  } catch (error) {
    console.error("M7 event write error:", error.message);
    return null;
  }
};

// ======================================
// SENDING TO n8n (backend -> n8n)
// ======================================

const postToN8n = async (event) => {
  const settings = automationSettings();
  const { webhookSecret, sharedSecret } = settings;
  const webhookUrl =
    event.type === M7.EVENT_TYPES.VISIT_COMPLETED
      ? settings.reviewWebhookUrl
      : settings.webhookUrl;
  if (!webhookUrl || !webhookSecret) throw new Error("N8N_NOT_CONFIGURED");

  // Only ids and times. No contact data, text, tokens or amounts.
  const rawBody = JSON.stringify({
    version: event.version,
    eventId: event.eventId,
    type: event.type,
    bookingId: event.bookingId ? String(event.bookingId) : undefined,
    alertId: event.alertId ?? undefined,
    occurredAt: new Date(event.occurredAt).toISOString(),
    delayMinutes: event.delayMinutes,
  });
  const timestamp = String(Date.now());

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), M7.SEND_TIMEOUT_MS);
  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-trimly-timestamp": timestamp,
        "x-trimly-signature": signBody(webhookSecret, timestamp, rawBody),
        "x-trimly-shared-secret": sharedSecret,
      },
      body: rawBody,
      signal: controller.signal,
    });
    // n8n answers 2xx only after it accepted the event.
    if (!response.ok) throw new Error(`N8N_HTTP_${response.status}`);
  } finally {
    clearTimeout(timer);
  }
};

const deliverClaimed = async (event, now) => {
  try {
    await postToN8n(event);
    await automationEventRepository.markAcked(event.eventId, new Date());
    return "ACKED";
  } catch (error) {
    // `attempts` still counts the attempts before this one.
    const attemptsAfter = event.attempts + 1;
    const failed = attemptsAfter > M7.MAX_RETRIES;
    const delay = M7.RETRY_DELAYS_SECONDS[Math.min(event.attempts, M7.RETRY_DELAYS_SECONDS.length - 1)];
    await automationEventRepository.markAttemptFailed(event.eventId, {
      failed,
      nextAttemptAt: new Date(now.getTime() + seconds(delay)),
      error: error.name === "AbortError" ? "N8N_TIMEOUT" : error.message,
    });
    if (failed) console.error(`M7 event ${event.eventId} gave up after ${attemptsAfter} attempts: ${error.message}`);
    return failed ? "FAILED" : "RETRY";
  }
};

// Sends one event now (used right after it was written).
export const deliverEventNow = async (eventId, now = new Date()) => {
  const claimed = await automationEventRepository.claimEvent(
    eventId,
    now,
    new Date(now.getTime() + seconds(M7.LEASE_SECONDS)),
  );
  return claimed ? deliverClaimed(claimed, now) : "SKIPPED";
};

// Cron: send every event that is due (new, or waiting for a retry).
export const deliverDueEvents = async (now = new Date(), limit = 25) => {
  let sent = 0;
  for (let i = 0; i < limit; i += 1) {
    const claimed = await automationEventRepository.claimNextDue(
      now,
      new Date(now.getTime() + seconds(M7.LEASE_SECONDS)),
    );
    if (!claimed) break;
    await deliverClaimed(claimed, now);
    sent += 1;
  }
  return sent;
};

// ======================================
// RECONCILE
// ======================================

// 1) EARN ledger rows from after the rollout date that have no event (a crash
//    between the points and the event). 2) Events n8n accepted but never
//    answered. Never touches rows from before M7_RECONCILE_FROM.
export const reconcileEvents = async (now = new Date()) => {
  if (!isLoyaltyAutomationEnabled() && !isReviewAutomationEnabled()) {
    return { created: 0, requeued: 0 };
  }

  let created = 0;
  const since = reconcileFrom();
  if (since && isLoyaltyAutomationEnabled()) {
    const rows = await loyaltyRepository.findEarnEntriesSince(since);
    const ids = rows.map((row) => `loyalty-credited:${row.bookingId}`);
    const existing = await automationEventRepository.findExistingEventIds(ids);
    for (const row of rows) {
      if (existing.has(`loyalty-credited:${row.bookingId}`)) continue;
      const event = await recordLoyaltyCredited(row.bookingId, now);
      if (event) created += 1;
    }
  }

  const result = await automationEventRepository.requeueUnanswered(
    new Date(now.getTime() - M7.NO_CALLBACK_AFTER_MINUTES * 60 * 1000),
    now,
    M7.MAX_RETRIES + 1,
  );
  return { created, requeued: result.modifiedCount ?? 0 };
};

// ======================================
// CALLBACK (n8n -> backend): POST /api/internal/m7/dispatch
// ======================================

const skip = async (eventId, reason, now) => {
  await automationEventRepository.markProcessed(
    eventId,
    { processedStatus: "SKIPPED", skipReason: reason },
    now,
  );
  return { status: "SKIPPED", reason };
};

// P4-43. The review request is sent only if the visit still qualifies now.
const dispatchVisitCompleted = async (event, now) => {
  const { eventId } = event;
  if (!isReviewAutomationEnabled()) return skip(eventId, "FEATURE_DISABLED", now);

  const booking = await bookingRepository.findBookingForReviewRequest(event.bookingId);
  if (!booking || booking.deletedAt) return skip(eventId, "BOOKING_NOT_FOUND", now);
  if (booking.statusId?.name !== "COMPLETED") return skip(eventId, "BOOKING_NOT_COMPLETED", now);

  // The customer who owns the booking is the only possible reviewer.
  if (!booking.customerId) return skip(eventId, "CUSTOMER_MISMATCH", now);

  const completedAt = booking.actualEndTime || booking.updatedAt || event.occurredAt;
  const windowMs = REVIEW_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  if (now.getTime() - new Date(completedAt).getTime() > windowMs) {
    return skip(eventId, "REVIEW_WINDOW_CLOSED", now);
  }
  if (await reviewRepository.findReviewByBookingId(event.bookingId)) {
    return skip(eventId, "REVIEW_EXISTS", now);
  }

  const result = await notifyReviewRequested({
    customerId: booking.customerId,
    bookingId: event.bookingId,
    branchId: booking.branchId,
  });
  if (result.failed) throw failWith(500, "DELIVERY_FAILED", "Could not create the notification");

  if (!result.created) {
    const existing = await notificationRepository.findNotificationByUserBookingType(
      booking.customerId,
      event.bookingId,
      "REVIEW_REQUESTED",
    );
    await automationEventRepository.markProcessed(
      eventId,
      { processedStatus: "SENT", notificationId: existing?._id ?? null },
      now,
    );
    return { status: "DUPLICATE", notificationId: existing?._id ?? null };
  }

  await automationEventRepository.markProcessed(
    eventId,
    { processedStatus: "SENT", notificationId: result.notificationId },
    now,
  );
  return { status: "SENT", notificationId: result.notificationId };
};

// Rechecks everything on the backend; n8n only says "this event is due".
export const dispatchEvent = async ({ eventId }, now = new Date()) => {
  const event = await automationEventRepository.findByEventId(eventId);
  if (!event) throw failWith(404, "EVENT_NOT_FOUND", "Unknown event");
  if (event.version !== M7.VERSION) throw failWith(400, "UNSUPPORTED_VERSION", "Unsupported event version");

  if (event.processedStatus) {
    return { status: "DUPLICATE", notificationId: event.notificationId ?? null };
  }

  // A call that comes early uses the original time, not the call time.
  const dueAt = new Date(event.occurredAt.getTime() + event.delayMinutes * 60 * 1000);
  if (now < dueAt) return { status: "TOO_EARLY", dueAt };

  if (event.type === M7.EVENT_TYPES.VISIT_COMPLETED) {
    return dispatchVisitCompleted(event, now);
  }
  if (event.type !== M7.EVENT_TYPES.LOYALTY_CREDITED) {
    return skip(eventId, "UNSUPPORTED_TYPE", now);
  }
  if (!isLoyaltyAutomationEnabled()) return skip(eventId, "FEATURE_DISABLED", now);

  const booking = await bookingRepository.findBookingForAutomation(event.bookingId);
  if (!booking || booking.deletedAt) return skip(eventId, "BOOKING_NOT_FOUND", now);
  if (booking.statusId?.name !== "COMPLETED") return skip(eventId, "BOOKING_NOT_COMPLETED", now);
  if (booking.remainingPaid === false) return skip(eventId, "VISIT_UNPAID", now);

  // The ledger is the only source of the points; automation never credits.
  const entry = await loyaltyRepository.findEntryByKey(`earn:${event.bookingId}`);
  if (!entry || entry.type !== "EARN" || !(entry.points > 0)) {
    return skip(eventId, "NO_POINTS_CREDITED", now);
  }
  if (String(entry.customerId) !== String(booking.customerId)) {
    return skip(eventId, "CUSTOMER_MISMATCH", now);
  }

  const result = await notifyLoyaltyEarned({
    customerId: booking.customerId,
    bookingId: event.bookingId,
    pointsAwarded: entry.points,
  });
  if (result.failed) throw failWith(500, "DELIVERY_FAILED", "Could not create the notification");

  if (!result.created) {
    // The customer already has this message (an earlier or parallel call).
    const existing = await notificationRepository.findNotificationByUserBookingType(
      booking.customerId,
      event.bookingId,
      "LOYALTY_EARNED",
    );
    await automationEventRepository.markProcessed(
      eventId,
      { processedStatus: "SENT", notificationId: existing?._id ?? null },
      now,
    );
    return { status: "DUPLICATE", notificationId: existing?._id ?? null };
  }

  await automationEventRepository.markProcessed(
    eventId,
    { processedStatus: "SENT", notificationId: result.notificationId },
    now,
  );
  return { status: "SENT", notificationId: result.notificationId };
};
