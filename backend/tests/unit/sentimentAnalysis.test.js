// P4-42: review sentiment through DeepInfra, rating fallback, and the owner
// alert (3 negative reviews in 7 days or a 20% decline, 24 hour cooldown).
import { describe, it, expect, beforeEach, afterEach, jest } from "@jest/globals";
import mongoose from "mongoose";
import User from "../../model/userModel.js";
import Branch from "../../model/branchModel.js";
import Review from "../../model/reviewModel.js";
import Notification from "../../model/notificationModel.js";
import SentimentAlert from "../../model/sentimentAlertModel.js";
import BranchSentimentState from "../../model/branchSentimentStateModel.js";
import {
  analysePendingReviews,
  analyseReview,
  combineWithRating,
  evaluateBranchAlert,
  evaluateRecentBranches,
  labelFromRating,
  parseModelAnswer,
  redactForModel,
  retryFailedAlertEmails,
  sentimentDeps,
} from "../../services/sentiment/sentimentService.js";
import { updateReview } from "../../services/review/reviewService.js";

const id = () => new mongoose.Types.ObjectId();
const DAY = 24 * 60 * 60 * 1000;
const realFetch = global.fetch;
const realSleep = sentimentDeps.sleep;
const realEmail = sentimentDeps.sendEmail;

const ENV = {
  M7_SENTIMENT_ENABLED: "true",
  DEEPINFRA_API_KEY: "test-key-123",
  DEEPINFRA_MODEL: "Qwen/Qwen2.5-72B-Instruct",
};

let seq = 0;
let owner;
let branch;
let sendEmail;
const now = () => new Date();
const ago = (days) => new Date(Date.now() - days * DAY);

const mkUser = (roles) => {
  seq += 1;
  return User.create({
    name: `Tester ${"abcdefghij"[seq % 10]}${"klmnopqrst"[Math.floor(seq / 10) % 10]}`,
    email: `user${seq}@test.com`,
    phone: `0300${String(2000000 + seq)}`,
    password: "hashed-password",
    roles,
    ...(roles.includes("SALON_OWNER") ? { cnic: "42101-1234567-8" } : {}),
  });
};

const mkBranch = (ownerId) =>
  Branch.create({
    ownerId,
    approvalStatus: "APPROVED",
    city: "Karachi",
    name: "Style Studio",
    address: "Street 1",
    area: "Clifton",
    location: { type: "Point", coordinates: [67.03, 24.81] },
  });

const mkReview = (over = {}) =>
  Review.create({
    bookingId: id(),
    customerId: id(),
    barberId: id(),
    branchId: branch._id,
    rating: 3,
    comment: "",
    aiSentiment: "PENDING",
    ...over,
  });

// A review that already has its sentiment, written `days` ago.
const labelled = (label, days = 0, over = {}) =>
  mkReview({ aiSentiment: label, createdAt: ago(days), comment: "x", ...over });

const modelAnswer = (sentiment, confidence = 0.9) => ({
  ok: true,
  status: 200,
  json: async () => ({ choices: [{ message: { content: JSON.stringify({ sentiment, confidence }) } }] }),
});

beforeEach(async () => {
  Object.assign(process.env, ENV);
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
  sentimentDeps.sleep = async () => {};
  sendEmail = jest.fn().mockResolvedValue({ success: true });
  sentimentDeps.sendEmail = sendEmail;
  global.fetch = jest.fn().mockResolvedValue(modelAnswer("POSITIVE"));
  owner = await mkUser(["SALON_OWNER"]);
  branch = await mkBranch(owner._id);
});

afterEach(() => {
  global.fetch = realFetch;
  sentimentDeps.sleep = realSleep;
  sentimentDeps.sendEmail = realEmail;
  for (const key of [...Object.keys(ENV), "M7_SENTIMENT_FROM"]) delete process.env[key];
  jest.restoreAllMocks();
});

describe("small helpers", () => {
  it("redacts emails, links, phone numbers and appointment codes", () => {
    const text = redactForModel("Call 0300-1234567 or mail ali@test.com, see https://x.pk/a, booking TRM-AB12CD");
    expect(text).not.toMatch(/0300|ali@|https|TRM-/);
    expect(text).toMatch(/\[number\].*\[email\].*\[link\].*\[code\]/);
  });

  it("judges a review without comment by its stars", () => {
    expect([1, 2, 3, 4, 5].map(labelFromRating)).toEqual(["NEGATIVE", "NEGATIVE", "NEUTRAL", "POSITIVE", "POSITIVE"]);
  });

  it("lets clear stars tip a neutral comment, and trusts a comment that fights the stars less", () => {
    expect(combineWithRating({ sentiment: "NEUTRAL", confidence: 0.6, rating: 1 })).toMatchObject({ sentiment: "NEGATIVE", source: "AI_RATING" });
    expect(combineWithRating({ sentiment: "NEUTRAL", confidence: 0.6, rating: 5 })).toMatchObject({ sentiment: "POSITIVE", source: "AI_RATING" });
    expect(combineWithRating({ sentiment: "NEUTRAL", confidence: 0.6, rating: 3 })).toMatchObject({ sentiment: "NEUTRAL", source: "AI" });
    expect(combineWithRating({ sentiment: "POSITIVE", confidence: 0.8, rating: 1 })).toMatchObject({ sentiment: "POSITIVE", confidence: 0.4 });
    expect(combineWithRating({ sentiment: "NEGATIVE", confidence: 0.8, rating: 4 })).toMatchObject({ sentiment: "NEGATIVE", confidence: 0.8 });
  });

  it("accepts only the three labels and clamps the confidence", () => {
    expect(parseModelAnswer('```json\n{"sentiment":"negative","confidence":1.7}\n```')).toEqual({ sentiment: "NEGATIVE", confidence: 1 });
    expect(parseModelAnswer('{"sentiment":"POSITIVE"}')).toEqual({ sentiment: "POSITIVE", confidence: null });
    expect(() => parseModelAnswer('{"sentiment":"ANGRY"}')).toThrow("MODEL_BAD_ANSWER");
    expect(() => parseModelAnswer("no json here")).toThrow("MODEL_BAD_ANSWER");
  });
});

describe("analysing one review", () => {
  it("does nothing while the feature is off", async () => {
    process.env.M7_SENTIMENT_ENABLED = "false";
    const review = await mkReview({ comment: "great" });
    expect(await analyseReview(review._id)).toEqual({ status: "DISABLED" });
    expect(global.fetch).not.toHaveBeenCalled();
    expect((await Review.findById(review._id)).aiSentiment).toBe("PENDING");
  });

  it("labels a review with only stars from the rating, with no model call", async () => {
    delete process.env.DEEPINFRA_API_KEY;
    const review = await mkReview({ rating: 2 });
    expect(await analyseReview(review._id)).toMatchObject({ status: "ANALYSED", sentiment: "NEGATIVE", source: "RATING" });
    expect(global.fetch).not.toHaveBeenCalled();
    expect(await Review.findById(review._id)).toMatchObject({ aiSentiment: "NEGATIVE", aiSource: "RATING", aiConfidence: null });
  });

  it("sends only redacted text and the key as a header, and stores label, confidence and source", async () => {
    const review = await mkReview({ rating: 5, comment: "Bohat acha kaam, call 03001234567 ali@test.com" });
    expect(await analyseReview(review._id)).toMatchObject({ status: "ANALYSED", sentiment: "POSITIVE" });

    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe("https://api.deepinfra.com/v1/openai/chat/completions");
    expect(options.headers.authorization).toBe("Bearer test-key-123");
    expect(options.body).not.toMatch(/03001234567|ali@test.com|test-key-123/);
    const sent = JSON.parse(options.body);
    expect(sent).toMatchObject({ model: "Qwen/Qwen2.5-72B-Instruct", temperature: 0 });
    expect(JSON.parse(sent.messages[1].content)).toEqual({ stars: 5, review: "Bohat acha kaam, call [number] [email]" });
    expect(await Review.findById(review._id)).toMatchObject({ aiSentiment: "POSITIVE", aiConfidence: 0.9, aiSource: "AI" });
  });

  it("lets the stars tip a neutral comment", async () => {
    global.fetch = jest.fn().mockResolvedValue(modelAnswer("NEUTRAL", 0.5));
    const review = await mkReview({ rating: 1, comment: "theek tha" });
    await analyseReview(review._id);
    expect(await Review.findById(review._id)).toMatchObject({ aiSentiment: "NEGATIVE", aiSource: "AI_RATING" });
  });

  it("keeps the review waiting, without counting an attempt, when the key is missing", async () => {
    delete process.env.DEEPINFRA_API_KEY;
    const review = await mkReview({ comment: "nice" });
    expect(await analyseReview(review._id)).toEqual({ status: "NOT_CONFIGURED" });
    const stored = await Review.findById(review._id);
    expect(stored).toMatchObject({ aiSentiment: "PENDING", sentimentAttempts: 0, sentimentLastError: "DEEPINFRA_NOT_CONFIGURED" });
    expect(stored.sentimentNextAttemptAt.getTime()).toBeGreaterThan(Date.now());
    expect(await analysePendingReviews()).toBe(0);
  });

  it("retries a transient error inside one call (two retries), then succeeds", async () => {
    global.fetch = jest.fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValueOnce(modelAnswer("NEGATIVE", 0.7));
    const review = await mkReview({ comment: "bura tha" });
    expect(await analyseReview(review._id)).toMatchObject({ status: "ANALYSED", sentiment: "NEGATIVE" });
    expect(global.fetch).toHaveBeenCalledTimes(3);
  });

  it("does not retry a permanent error inside the call, and schedules later attempts that stop after five", async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 401 });
    const review = await mkReview({ comment: "nice" });

    expect(await analyseReview(review._id)).toEqual({ status: "FAILED" });
    expect(global.fetch).toHaveBeenCalledTimes(1);
    let stored = await Review.findById(review._id);
    expect(stored).toMatchObject({ aiSentiment: "PENDING", sentimentAttempts: 1, sentimentLastError: "DEEPINFRA_HTTP_401" });
    expect(stored.sentimentNextAttemptAt.getTime()).toBeGreaterThan(Date.now());
    // Not due yet.
    expect(await analyseReview(review._id)).toEqual({ status: "NOT_CLAIMED" });

    await Review.updateOne({ _id: review._id }, { $set: { sentimentAttempts: 5, sentimentNextAttemptAt: ago(1) } });
    expect(await analyseReview(review._id)).toEqual({ status: "NOT_CLAIMED" });
    expect(await analysePendingReviews()).toBe(0);
  });

  it("treats an unreadable answer as a failed attempt", async () => {
    global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "I am not sure" } }] }) });
    const review = await mkReview({ comment: "hmm" });
    expect(await analyseReview(review._id)).toEqual({ status: "FAILED" });
    expect(await Review.findById(review._id)).toMatchObject({ aiSentiment: "PENDING", sentimentAttempts: 1, sentimentLastError: "MODEL_BAD_ANSWER" });
  });

  it("drops an answer for a comment that was edited while the model was working", async () => {
    const review = await mkReview({ comment: "old comment" });
    global.fetch = jest.fn().mockImplementation(async () => {
      await Review.updateOne({ _id: review._id }, { $set: { comment: "new comment" }, $inc: { commentRevision: 1 } });
      return modelAnswer("NEGATIVE");
    });
    expect(await analyseReview(review._id)).toEqual({ status: "STALE" });
    expect((await Review.findById(review._id)).aiSentiment).toBe("PENDING");
  });

  it("handles a review written before the new fields existed, and picks up waiting reviews", async () => {
    const review = await mkReview({ comment: "ok" });
    await Review.collection.updateOne({ _id: review._id }, { $unset: { commentRevision: "", sentimentAttempts: "", sentimentNextAttemptAt: "", sentimentLeaseUntil: "", aiSource: "" } });
    expect(await analysePendingReviews()).toBe(1);
    expect((await Review.findById(review._id)).aiSentiment).toBe("POSITIVE");
  });

  it("does not take reviews that are deleted or already analysed", async () => {
    await mkReview({ comment: "gone", deletedAt: new Date() });
    await mkReview({ comment: "done", aiSentiment: "NEGATIVE" });
    expect(await analysePendingReviews()).toBe(0);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

describe("editing a review", () => {
  const edited = async (over = {}) => {
    const customerId = id();
    const review = await mkReview({ customerId, comment: "first", rating: 4, aiSentiment: "POSITIVE", aiConfidence: 0.8, aiSource: "AI", ...over });
    return { customerId, review };
  };

  it("starts a new analysis when the comment changes", async () => {
    process.env.M7_SENTIMENT_ENABLED = "false";
    const { customerId, review } = await edited();
    await updateReview(customerId, review._id, { comment: "second" });
    expect(await Review.findById(review._id)).toMatchObject({
      aiSentiment: "PENDING", aiConfidence: null, aiSource: null, commentRevision: 1, sentimentAttempts: 0,
    });
  });

  it("starts a new analysis for new stars only while the feature is on", async () => {
    process.env.M7_SENTIMENT_ENABLED = "false";
    const first = await edited();
    await updateReview(first.customerId, first.review._id, { rating: 1 });
    expect((await Review.findById(first.review._id)).aiSentiment).toBe("POSITIVE");

    delete process.env.DEEPINFRA_API_KEY;
    process.env.M7_SENTIMENT_ENABLED = "true";
    const second = await edited({ comment: "" });
    await updateReview(second.customerId, second.review._id, { rating: 1 });
    await new Promise((resolve) => setTimeout(resolve, 100));
    // The stars alone decide, so the background analysis finishes at once.
    expect(await Review.findById(second.review._id)).toMatchObject({ aiSentiment: "NEGATIVE", aiSource: "RATING", commentRevision: 1 });
  });
});

describe("the owner alert", () => {
  beforeEach(() => {
    process.env.M7_SENTIMENT_FROM = ago(1).toISOString();
  });

  const evaluate = () => evaluateBranchAlert(branch._id, now());

  it("rule A: a third negative review in 7 days alerts the owner (two older ones count)", async () => {
    await labelled("NEGATIVE", 4);
    await labelled("NEGATIVE", 2);
    expect(await evaluate()).toBeNull();

    await labelled("NEGATIVE", 0);
    const result = await evaluate();
    expect(result).toMatchObject({ rule: "THREE_NEGATIVE" });

    const note = await Notification.findOne({ type: "REVIEW_NEGATIVE" });
    expect(String(note.userId)).toBe(String(owner._id));
    expect(note).toMatchObject({ title: "Review trend alert", message: "Your salon's review trend needs attention.", status: "SENT" });
    expect(note.data).toMatchObject({ branchId: String(branch._id), rule: "THREE_NEGATIVE", recipientRole: "SALON_OWNER" });
    expect(String(note.bookingId)).toBe(String(result.alertId));
    expect(JSON.stringify(note)).not.toMatch(/comment|rating/);
    expect(await SentimentAlert.countDocuments({})).toBe(1);
  });

  it("emails the owner once with the salon name and no review text", async () => {
    await labelled("NEGATIVE", 4);
    await labelled("NEGATIVE", 2);
    await labelled("NEGATIVE", 0);
    await evaluate();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledWith(owner.email, "Style Studio");
    expect(await SentimentAlert.findOne({})).toMatchObject({ emailStatus: "SENT", emailAttempts: 1 });
  });

  it("rule B: a 20% fall of the weekly average alerts (0.875 to 0.667)", async () => {
    for (const label of ["POSITIVE", "POSITIVE", "POSITIVE", "NEUTRAL"]) await labelled(label, 10);
    await labelled("POSITIVE", 3);
    await labelled("NEUTRAL", 2);
    await labelled("NEUTRAL", 0);
    expect(await evaluate()).toMatchObject({ rule: "DECLINE" });
    expect((await SentimentAlert.findOne({})).stats).toMatchObject({ priorCount: 4, priorMean: 0.88, currentCount: 3, currentMean: 0.67 });
  });

  it("rule B needs 3 analysed reviews in each window and a baseline above zero", async () => {
    for (const label of ["POSITIVE", "POSITIVE"]) await labelled(label, 10);
    for (const label of ["NEUTRAL", "NEUTRAL", "NEUTRAL"]) await labelled(label, 0);
    expect(await evaluate()).toBeNull();

    await BranchSentimentState.deleteMany({});
    await Review.deleteMany({});
    for (const label of ["NEGATIVE", "NEGATIVE", "NEGATIVE"]) await labelled(label, 10);
    for (const label of ["NEGATIVE", "NEGATIVE", "POSITIVE"]) await labelled(label, 0);
    // Only two negatives now, a zero baseline: no decline test.
    expect(await evaluate()).toBeNull();
  });

  it("does not alert on a smaller fall", async () => {
    for (const label of ["POSITIVE", "POSITIVE", "POSITIVE", "NEUTRAL"]) await labelled(label, 10);
    for (const label of ["POSITIVE", "POSITIVE", "NEUTRAL"]) await labelled(label, 0);
    expect(await evaluate()).toBeNull();
  });

  it("ignores pending and deleted reviews", async () => {
    await labelled("NEGATIVE", 3);
    await labelled("NEGATIVE", 0);
    await labelled("PENDING", 0);
    await labelled("NEGATIVE", 0, { deletedAt: new Date() });
    expect(await evaluate()).toBeNull();
  });

  it("never alerts for reviews from before the rollout, or while the start time is empty", async () => {
    process.env.M7_SENTIMENT_FROM = new Date(Date.now() + DAY).toISOString();
    for (let i = 0; i < 3; i += 1) await labelled("NEGATIVE", 1);
    expect(await evaluate()).toBeNull();
    expect(await evaluateRecentBranches()).toBe(0);

    process.env.M7_SENTIMENT_FROM = "";
    expect(await evaluate()).toBeNull();

    // Old reviews alone do not start an alert even after the date passed.
    process.env.M7_SENTIMENT_FROM = ago(0.001).toISOString();
    expect(await evaluate()).toBeNull();
  });

  it("holds the 24 hour cooldown, and alerts again only for a new qualifying set", async () => {
    await labelled("NEGATIVE", 4);
    await labelled("NEGATIVE", 2);
    await labelled("NEGATIVE", 0);
    expect(await evaluate()).not.toBeNull();
    expect(await evaluate()).toBeNull();

    // A new negative inside the cooldown is not alerted.
    await labelled("NEGATIVE", 0);
    expect(await evaluate()).toBeNull();

    // The cooldown ends but the same reviews are still the cause: nothing new.
    await BranchSentimentState.updateOne({}, { $set: { cooldownUntil: ago(0.01) } });
    expect(await evaluate()).not.toBeNull();
    expect(await evaluate()).toBeNull();
    await BranchSentimentState.updateOne({}, { $set: { cooldownUntil: ago(0.01) } });
    expect(await evaluate()).toBeNull();
    expect(await SentimentAlert.countDocuments({})).toBe(2);
    expect(await Notification.countDocuments({ type: "REVIEW_NEGATIVE" })).toBe(2);
  });

  it("makes one alert when checks run at the same time", async () => {
    await labelled("NEGATIVE", 4);
    await labelled("NEGATIVE", 2);
    await labelled("NEGATIVE", 0);
    await Promise.all([evaluate(), evaluate(), evaluate()]);
    expect(await SentimentAlert.countDocuments({})).toBe(1);
    expect(await Notification.countDocuments({ type: "REVIEW_NEGATIVE" })).toBe(1);
  });

  it("goes to the owner of the salon right now", async () => {
    const newOwner = await mkUser(["SALON_OWNER"]);
    await Branch.updateOne({ _id: branch._id }, { $set: { ownerId: newOwner._id } });
    await labelled("NEGATIVE", 4);
    await labelled("NEGATIVE", 2);
    await labelled("NEGATIVE", 0);
    await evaluate();
    expect(String((await Notification.findOne({ type: "REVIEW_NEGATIVE" })).userId)).toBe(String(newOwner._id));
    expect(sendEmail).toHaveBeenCalledWith(newOwner.email, "Style Studio");
  });

  it("sends nothing when the owner account is deleted", async () => {
    await User.updateOne({ _id: owner._id }, { $set: { deletedAt: new Date() } });
    await labelled("NEGATIVE", 4);
    await labelled("NEGATIVE", 2);
    await labelled("NEGATIVE", 0);
    expect(await evaluate()).toBeNull();
    expect(await Notification.countDocuments({ type: "REVIEW_NEGATIVE" })).toBe(0);
  });

  it("keeps the push when the email fails, and retries only the email (up to 3 attempts)", async () => {
    sendEmail.mockResolvedValue({ success: false, error: "smtp down" });
    await labelled("NEGATIVE", 4);
    await labelled("NEGATIVE", 2);
    await labelled("NEGATIVE", 0);
    await evaluate();
    expect(await Notification.countDocuments({ type: "REVIEW_NEGATIVE" })).toBe(1);
    expect(await SentimentAlert.findOne({})).toMatchObject({ emailStatus: "FAILED", emailAttempts: 1 });

    expect(await retryFailedAlertEmails()).toBe(1);
    expect(await SentimentAlert.findOne({})).toMatchObject({ emailStatus: "FAILED", emailAttempts: 2 });

    sendEmail.mockResolvedValue({ success: true });
    await retryFailedAlertEmails();
    expect(await SentimentAlert.findOne({})).toMatchObject({ emailStatus: "SENT", emailAttempts: 3 });
    expect(await retryFailedAlertEmails()).toBe(0);
    expect(await Notification.countDocuments({ type: "REVIEW_NEGATIVE" })).toBe(1);
  });

  it("the cron sweep finds a branch whose window turned over", async () => {
    await labelled("NEGATIVE", 4);
    await labelled("NEGATIVE", 2);
    await labelled("NEGATIVE", 0);
    expect(await evaluateRecentBranches()).toBe(1);
    expect(await evaluateRecentBranches()).toBe(0);
  });

  it("end to end: three new reviews, the third one (negative text) creates the alert", async () => {
    global.fetch = jest.fn().mockResolvedValue(modelAnswer("NEGATIVE", 0.95));
    await mkReview({ rating: 1 });
    await mkReview({ rating: 2 });
    expect(await analysePendingReviews()).toBe(2);
    expect(await SentimentAlert.countDocuments({})).toBe(0);

    await mkReview({ rating: 1, comment: "bohat bura service, paisa zaya" });
    expect(await analysePendingReviews()).toBe(1);
    expect(await SentimentAlert.countDocuments({})).toBe(1);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});
