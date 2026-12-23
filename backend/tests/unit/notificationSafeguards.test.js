import { jest, it, expect, beforeEach, afterEach } from "@jest/globals";
import mongoose from "mongoose";
import { Expo } from "expo-server-sdk";
import Notification from "../../model/notificationModel.js";
import User from "../../model/userModel.js";
import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import * as inbox from "../../repository/notificationRepository.js";

const emit = jest.fn();
const getIO = jest.fn();
jest.unstable_mockModule("../../config/socket.js", () => ({ getIO }));
const { notifyBookingConfirmed, notifyBookingAccepted, notifyBookingCancelled, processDueNotifications } =
  await import("../../services/notification/notificationService.js");
const { sendExpoPushNotification } = await import("../../services/notification/expoPushService.js");

const id = () => new mongoose.Types.ObjectId();
const phone = "ExpoPushToken[test-device]";
const seed = async (tokens = [phone]) => {
  const _id = id();
  await User.collection.insertOne({
    _id, email: _id + "@example.org", phone: String(_id), deletedAt: null,
    pushTokens: tokens.map(token => ({ token, platform: "android" })),
  });
  return _id;
};
const notice = userId => ({
  _id: id(), userId, bookingId: id(), type: "BOOKING_CONFIRMED",
  title: "Booking confirmed", message: "Private message", sentAt: new Date(),
  data: { appointmentCode: "private-code", reason: "private-reason", rebook: { key: "private-data" },
    recipientId: "wrong", type: "wrong", bookingId: "wrong", notificationId: "wrong" },
});
const booking = async () => ({
  _id: id(), customerId: await seed(), barberId: await seed(["ExpoPushToken[barber]"]),
  bookingDate: new Date(Date.now() + 3 * 86400000), startTime: "12:00",
  holdExpiresAt: new Date(Date.now() + 180000), depositAmount: 350, appointmentCode: "private-code",
});
let send;
beforeEach(async () => {
  await Notification.init();
  emit.mockReset();
  getIO.mockReset().mockReturnValue({ to: () => ({ emit }) });
  send = jest.spyOn(Expo.prototype, "sendPushNotificationsAsync")
    .mockImplementation(async messages => messages.map(() => ({ status: "ok" })));
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

it("keeps device addresses out of ordinary profile queries but usable by Expo", async () => {
  const userId = await seed();
  expect((await User.findById(userId).lean()).pushTokens).toBeUndefined();
  await sendExpoPushNotification(notice(userId));
  expect(send.mock.calls[0][0][0].to).toBe(phone);
});

it("deduplicates old device entries and sends only trusted routing metadata", async () => {
  const entry = notice(await seed([phone, phone, "invalid"]));
  await sendExpoPushNotification(entry);
  expect(send).toHaveBeenCalledTimes(1);
  const messages = send.mock.calls[0][0];
  expect(messages).toHaveLength(1);
  expect(messages[0].data).toEqual({
    recipientId: String(entry.userId), type: entry.type, notificationId: String(entry._id),
    bookingId: String(entry.bookingId), sentAt: entry.sentAt.toISOString(),
  });
  expect(JSON.stringify(messages)).not.toMatch(/private|appointmentCode|rebook/i);
});

it("does not push to a deleted user", async () => {
  const userId = await seed();
  await User.updateOne({ _id: userId }, { $set: { deletedAt: new Date() } });
  await sendExpoPushNotification(notice(userId));
  expect(send).not.toHaveBeenCalled();
});

it.each(["QUEUE_EXPIRED", "QUEUE_SLOT_TAKEN", "BREAK_OVER"])(
  "does not route a %s id as a booking", async type => {
    const row = { ...notice(await seed()), type };
    await sendExpoPushNotification(row);
    const data = send.mock.calls[0][0][0].data;
    expect(data.bookingId).toBeUndefined();
    if (type.startsWith("QUEUE")) expect(data.queueId).toBe(String(row.bookingId));
  },
);

it("keeps the real booking and queue ids separate for a promoted customer", async () => {
  const queueId = String(id());
  const row = { ...notice(await seed()), type: "QUEUE_PROMOTED", data: { queueId } };
  await sendExpoPushNotification(row);
  expect(send.mock.calls[0][0][0].data).toMatchObject({ bookingId: String(row.bookingId), queueId });
});

it("preserves the Phase 10 acceptance deadline, cancellation reason and live events in the app", async () => {
  const b = await booking();
  await notifyBookingAccepted(b);
  await notifyBookingCancelled(b, { reason: "private-reason", isLateCancel: true });
  const customer = await inbox.getUserNotifications(b.customerId);
  const barber = await inbox.getUserNotifications(b.barberId);
  expect(customer.notifications[0].data).toMatchObject({ depositAmount: 350, expiresAt: b.holdExpiresAt });
  expect(barber.notifications[0].data).toMatchObject({ reason: "private-reason", isLateCancel: true });
  expect(emit.mock.calls.filter(([event]) => event === "booking:status-changed")
    .map(([, payload]) => payload.status)).toEqual(["PENDING_CUSTOMER", "CANCELLED"]);
  expect(send).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(send.mock.calls)).not.toContain("private-reason");
  expect(JSON.stringify(emit.mock.calls)).not.toContain("private-code");
});

it("confirms both recipients and schedules a reminder for each if sockets are offline", async () => {
  getIO.mockImplementation(() => { throw new Error("offline"); });
  const b = await booking();
  await notifyBookingConfirmed(b);
  expect(send).toHaveBeenCalledTimes(2);
  expect(await Notification.countDocuments({ type: "BOOKING_CONFIRMED" })).toBe(2);
  // The customer and the barber each get one reminder.
  expect(await Notification.countDocuments({ type: "APPOINTMENT_REMINDER_1H", status: "SCHEDULED" })).toBe(2);
  expect(await Notification.countDocuments({ type: "APPOINTMENT_REMINDER_1H", userId: b.barberId })).toBe(1);
  expect(await Notification.countDocuments({ "data.appointmentCode": { $exists: true } })).toBe(0);
});

it("redacts legacy codes in list and mark-read responses without removing legitimate details", async () => {
  const row = notice(await seed());
  await Notification.create(row);
  const list = await inbox.getUserNotifications(row.userId);
  expect(list.notifications[0].data).not.toHaveProperty("appointmentCode");
  const read = await inbox.markNotificationRead(row.userId, row._id);
  expect(read.isRead).toBe(true);
  expect(read.data.reason).toBe("private-reason");
  expect(read.data).not.toHaveProperty("appointmentCode");
});

it("redacts older reminders on the socket and in push data", async () => {
  const b = await booking();
  const statusId = id();
  await Status.collection.insertOne({ _id: statusId, name: "CONFIRMED", type: "BOOKING" });
  await Booking.collection.insertOne({ ...b, statusId, deletedAt: null });
  await Notification.create({
    ...notice(b.customerId), bookingId: b._id, type: "APPOINTMENT_REMINDER_1H",
    scheduledAt: new Date(0), status: "SCHEDULED", sentAt: null,
  });
  await processDueNotifications();
  expect(send).toHaveBeenCalledTimes(1);
  expect(emit).toHaveBeenCalledTimes(1);
  expect(JSON.stringify([emit.mock.calls, send.mock.calls])).not.toContain("private-code");
});

it("moves a repeated proposal to page one while retaining its id and unread state", async () => {
  const row = { ...notice(id()), type: "RESCHEDULE_REQUESTED", sentAt: new Date(1000) };
  const first = await inbox.upsertNotification(row);
  await inbox.markNotificationRead(row.userId, first._id);
  await Notification.create({ ...notice(row.userId), sentAt: new Date(2000) });
  await inbox.upsertNotification({ ...row, sentAt: new Date(3000) });
  const page = await inbox.getUserNotifications(row.userId, 1, 1);
  expect(page.pagination.total).toBe(2);
  expect(page.notifications[0]._id).toEqual(first._id);
  expect(page.notifications[0].isRead).toBe(false);
});
