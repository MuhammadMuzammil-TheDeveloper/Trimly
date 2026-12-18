import { describe, it, expect, beforeAll, beforeEach } from "@jest/globals";
import mongoose from "mongoose";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import Branch from "../../model/branchModel.js";
import BarberProfile from "../../model/barberProfileModel.js";
import User from "../../model/userModel.js";
import Review from "../../model/reviewModel.js";
import LoyaltyEntry from "../../model/loyaltyEntryModel.js";
import Conversation from "../../model/conversationModel.js";
import Message from "../../model/messageModel.js";

import { completeService } from "../../services/barber/barberOperationService.js";
import {
  getLoyaltySummary,
  getLoyaltyHistory,
} from "../../services/customer/loyaltyService.js";
import * as reviews from "../../services/review/reviewService.js";
import { getBarberRating } from "../../services/customer/barberRatingService.js";
import * as chat from "../../services/chat/salonChatService.js";
import { getPastBookings } from "../../services/booking/pastBookingService.js";
import {
  createReviewSchema,
  updateReviewSchema,
} from "../../validation/review/reviewValidation.js";

const oid = () => new mongoose.Types.ObjectId();
const DAY = 24 * 60 * 60 * 1000;

let ids;

// Indexes provide the duplicate protection, so build them before testing it.
beforeAll(async () => {
  await Promise.all(
    [LoyaltyEntry, Review, Conversation, Message].map((m) => m.init()),
  );
});

// Documents are inserted raw so tests do not depend on unrelated required fields.
beforeEach(async () => {
  const status = {};
  for (const name of ["IN_PROGRESS", "COMPLETED", "CONFIRMED", "CANCELLED"]) {
    status[name] = (await Status.create({ name, type: "BOOKING" }))._id;
  }
  await Status.create({ name: "SUCCESS", type: "PAYMENT" });
  ids = {
    owner: oid(),
    stranger: oid(),
    customer: oid(),
    barber: oid(),
    profile: oid(),
    branch: oid(),
    status,
  };
  await User.collection.insertMany([
    { _id: ids.customer, name: "Sara", email: "customer@test.local", phone: "03000000001", loyaltyPoints: 0, deletedAt: null },
    { _id: ids.barber, name: "Ali", email: "barber@test.local", phone: "03000000002", deletedAt: null },
    { _id: ids.owner, name: "Owner", email: "owner@test.local", phone: "03000000003", deletedAt: null },
  ]);
  await Branch.collection.insertOne({
    _id: ids.branch,
    ownerId: ids.owner,
    name: "Test Salon",
    approvalStatus: "APPROVED",
    avgRating: 0,
    ratingCount: 0,
    deletedAt: null,
  });
  await BarberProfile.collection.insertOne({
    _id: ids.profile,
    userId: ids.barber,
    currentBranchId: ids.branch,
    avgRating: 0,
    ratingCount: 0,
    deletedAt: null,
  });
});

const makeBooking = async (statusName, extra = {}) => {
  const booking = {
    _id: oid(),
    customerId: ids.customer,
    barberId: ids.barber,
    branchId: ids.branch,
    statusId: ids.status[statusName],
    bookingDate: new Date("2020-01-01T00:00:00.000Z"),
    startTime: "10:00",
    endTime: "10:30",
    totalAmount: 800,
    services: [],
    deletedAt: null,
    ...(statusName === "COMPLETED" && { actualEndTime: new Date() }),
    ...extra,
  };
  await Booking.collection.insertOne(booking);
  return booking._id;
};

describe("loyalty (P4-31)", () => {
  it("gives a new member zeros", async () => {
    expect(await getLoyaltySummary(ids.customer)).toEqual({
      balance: 0,
      completedCount: 0,
      visitsUntilBonus: 5,
      redeemablePoints: 0,
      nextExpiryAt: null,
    });
  });

  it("awards once when the same visit is completed twice at the same time", async () => {
    const bookingId = await makeBooking("IN_PROGRESS");
    const results = await Promise.all([
      completeService(ids.barber, bookingId, { customerPaid: true }),
      completeService(ids.barber, bookingId, { customerPaid: true }),
    ]);

    expect(results.map((r) => r.pointsAwarded)).toEqual([8, 8]);
    expect(await LoyaltyEntry.countDocuments()).toBe(1);
    expect((await User.findById(ids.customer).lean()).loyaltyPoints).toBe(8);
  });

  it("adds the fifth-visit bonus once", async () => {
    let fifth;
    for (let i = 0; i < 5; i += 1) {
      fifth = await makeBooking("IN_PROGRESS");
      await completeService(ids.barber, fifth, { customerPaid: true });
    }
    const replay = await completeService(ids.barber, fifth, { customerPaid: true });

    expect(replay.pointsAwarded).toBe(28);
    const summary = await getLoyaltySummary(ids.customer);
    expect(summary.balance).toBe(60);
    expect(summary.completedCount).toBe(5);
    const history = await getLoyaltyHistory(ids.customer, { limit: 2 });
    expect(history.total).toBe(5);
    expect(history.items[0]).toMatchObject({ points: 28, balanceAfter: 60 });
  });

  it("awards nothing for a cancelled booking", async () => {
    const bookingId = await makeBooking("CANCELLED");
    await expect(completeService(ids.barber, bookingId)).rejects.toThrow("INVALID_STATE");
    expect(await LoyaltyEntry.countDocuments()).toBe(0);
  });
});

describe("reviews (P4-30)", () => {
  const submit = async (rating) =>
    reviews.submitReview(ids.customer, {
      bookingId: await makeBooking("COMPLETED"),
      rating,
      comment: "ok",
    });

  it("keeps exact averages through an edit", async () => {
    const created = [];
    for (const rating of [5, 5, 5, 4, 3, 3, 4, 3]) created.push(await submit(rating));

    let rating = await getBarberRating(String(ids.profile));
    expect(rating).toMatchObject({ averageRating: 4, totalRatings: 8 });

    await reviews.updateReview(ids.customer, created[4]._id, { rating: 5 });
    rating = await getBarberRating(String(ids.profile));
    expect(rating.averageRating).toBe(4.25);
    expect((await Branch.findById(ids.branch).lean()).avgRating).toBe(4.25);

    const owner = await reviews.getOwnerReviews(ids.owner, { limit: 1 });
    expect(owner.reviews).toHaveLength(1);
    expect(owner.stats).toMatchObject({ averageRating: 4.25, totalRatings: 8 });
  });

  it("rejects duplicates, late reviews, late edits and strangers", async () => {
    const bookingId = await makeBooking("COMPLETED");
    const review = await reviews.submitReview(ids.customer, { bookingId, rating: 5 });
    await expect(
      reviews.submitReview(ids.customer, { bookingId, rating: 4 }),
    ).rejects.toThrow("ALREADY_REVIEWED");

    const old = await makeBooking("COMPLETED", {
      actualEndTime: new Date(Date.now() - 15 * DAY),
    });
    await expect(
      reviews.submitReview(ids.customer, { bookingId: old, rating: 4 }),
    ).rejects.toThrow("REVIEW_WINDOW_CLOSED");

    await expect(
      reviews.updateReview(ids.stranger, review._id, { rating: 1 }),
    ).rejects.toThrow("REVIEW_NOT_FOUND");

    await Review.collection.updateOne(
      { _id: review._id },
      { $set: { createdAt: new Date(Date.now() - 2 * DAY) } },
    );
    await expect(
      reviews.updateReview(ids.customer, review._id, { rating: 1 }),
    ).rejects.toThrow("EDIT_WINDOW_CLOSED");
  });

  it("shows review state on past bookings", async () => {
    await submit(5);
    await makeBooking("COMPLETED");
    const { bookings } = await getPastBookings(String(ids.customer));

    expect(bookings.filter((b) => b.canReview)).toHaveLength(1);
    expect(bookings.filter((b) => b.canEditReview)).toHaveLength(1);
  });

  it("validates stars and comment length", () => {
    const bookingId = String(oid());
    expect(createReviewSchema.validate({ bookingId, rating: 4.5 }).error).toBeDefined();
    expect(
      createReviewSchema.validate({ bookingId, rating: 4, comment: "a".repeat(501) }).error,
    ).toBeDefined();
    expect(updateReviewSchema.validate({}).error).toBeDefined();
  });
});

describe("customer-salon chat (P4-32)", () => {
  const open = async () =>
    chat.openConversation(ids.customer, await makeBooking("CONFIRMED"));
  const send = (user, id, clientMessageId, text = "Hello") =>
    chat.sendMessage(user, id, { clientMessageId, text });

  it("keeps one thread per customer and salon", async () => {
    const first = await open();
    const second = await open();
    expect(second._id).toBe(first._id);
    expect(first).toMatchObject({ branchName: "Test Salon", canSend: true, unreadCount: 0 });
  });

  it("does not open for a cancelled booking", async () => {
    await expect(
      chat.openConversation(ids.customer, await makeBooking("CANCELLED")),
    ).rejects.toThrow("CHAT_NOT_AVAILABLE");
  });

  it("is idempotent, counts unread and reads forward", async () => {
    const { _id } = await open();
    const one = await send(ids.customer, _id, "a1");
    const retry = await send(ids.customer, _id, "a1");
    await send(ids.customer, _id, "a2", "Second");

    expect(retry.message._id).toBe(one.message._id);
    expect(retry.duplicate).toBe(true);

    const list = await chat.listConversations(ids.owner);
    expect(list.conversations[0]).toMatchObject({ counterpartName: "Sara", unreadCount: 2 });

    const page = await chat.getMessages(ids.owner, _id, { after: 1 });
    expect(page.messages.map((m) => m.text)).toEqual(["Second"]);

    const { result } = await chat.markRead(ids.owner, _id, 99);
    expect(result).toMatchObject({ throughSequence: 2, unreadCount: 0, totalUnreadCount: 0 });
  });

  it("hides threads from others and honours block and report", async () => {
    const { _id } = await open();
    await expect(chat.getMessages(ids.barber, _id, {})).rejects.toThrow(
      "CONVERSATION_NOT_FOUND",
    );

    const { message } = await send(ids.owner, _id, "o1");
    await chat.setBlocked(ids.customer, _id, true);
    await expect(send(ids.owner, _id, "o2")).rejects.toThrow("CHAT_BLOCKED");
    // The other side cannot clear the caller's block.
    expect((await chat.setBlocked(ids.owner, _id, false)).canSend).toBe(false);

    const report = await chat.reportMessage(ids.customer, _id, {
      messageId: message._id,
      reason: "Abusive",
    });
    expect(report.status).toBe("RECEIVED");
  });
});
