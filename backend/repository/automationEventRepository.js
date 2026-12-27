import AutomationEvent from "../model/automationEventModel.js";

export const findByEventId = async (eventId) =>
  AutomationEvent.findOne({ eventId }).lean();

// The same event id is only stored once.
export const createEventIfAbsent = async (data) => {
  try {
    const event = await AutomationEvent.create(data);
    return { event: event.toObject(), created: true };
  } catch (error) {
    if (error.code !== 11000) throw error;
    return { event: await findByEventId(data.eventId), created: false };
  }
};

// Takes the next event that is due and holds it for `leaseUntil`, so two
// workers never send the same event at once.
export const claimNextDue = async (now, leaseUntil) =>
  AutomationEvent.findOneAndUpdate(
    { deliveryStatus: "PENDING", nextAttemptAt: { $lte: now } },
    { $set: { nextAttemptAt: leaseUntil } },
    { sort: { nextAttemptAt: 1 }, returnDocument: "after" },
  ).lean();

export const claimEvent = async (eventId, now, leaseUntil) =>
  AutomationEvent.findOneAndUpdate(
    { eventId, deliveryStatus: "PENDING", nextAttemptAt: { $lte: now } },
    { $set: { nextAttemptAt: leaseUntil } },
    { returnDocument: "after" },
  ).lean();

export const markAcked = async (eventId, now) =>
  AutomationEvent.updateOne(
    { eventId },
    { $set: { deliveryStatus: "ACKED", ackedAt: now, lastError: null }, $inc: { attempts: 1 } },
  );

export const markAttemptFailed = async (eventId, { failed, nextAttemptAt, error }) =>
  AutomationEvent.updateOne(
    { eventId },
    {
      $set: {
        deliveryStatus: failed ? "FAILED" : "PENDING",
        nextAttemptAt,
        lastError: String(error).slice(0, 300),
      },
      $inc: { attempts: 1 },
    },
  );

// Only the first final answer is stored; a second one gets null back.
export const markProcessed = async (eventId, fields, now) =>
  AutomationEvent.findOneAndUpdate(
    { eventId, processedStatus: null },
    { $set: { ...fields, processedAt: now } },
    { returnDocument: "after" },
  ).lean();

// n8n accepted the event but never called back: send it again (the callback
// is safe to repeat, so a second send cannot message the customer twice).
// An event with a delay is only "late" after its due time plus the grace
// period, otherwise n8n is still legitimately waiting.
export const requeueUnanswered = async (ackedBefore, now, maxAttempts) =>
  AutomationEvent.updateMany(
    {
      deliveryStatus: "ACKED",
      processedStatus: null,
      ackedAt: { $lt: ackedBefore },
      attempts: { $lt: maxAttempts },
      $or: [{ dueAt: null }, { dueAt: { $lt: ackedBefore } }],
    },
    { $set: { deliveryStatus: "PENDING", nextAttemptAt: now } },
  );

export const findExistingEventIds = async (eventIds) =>
  new Set(
    (await AutomationEvent.find({ eventId: { $in: eventIds } }).select("eventId").lean())
      .map((row) => row.eventId),
  );
