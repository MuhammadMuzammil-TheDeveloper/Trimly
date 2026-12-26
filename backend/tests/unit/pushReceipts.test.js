// Push delivery receipts: Expo reports the real result later, so failures that
// a "ok" ticket hides (wrong Firebase key, removed device) must reach the log.
import { jest, it, expect, beforeEach, afterEach } from "@jest/globals";
import User from "../../model/userModel.js";
import { checkPushReceipts } from "../../services/notification/expoPushService.js";

const GOOD = "ExponentPushToken[goodgoodgoodgoodgoodgo]";
const DEAD = "ExponentPushToken[deaddeaddeaddeaddeaddea]";

const fakeClient = (receipts) => ({
  chunkPushNotificationReceiptIds: (ids) => [ids],
  getPushNotificationReceiptsAsync: jest.fn().mockResolvedValue(receipts),
});

let warn;
beforeEach(() => {
  warn = jest.spyOn(console, "warn").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

it("logs the Expo error code of a failed receipt and keeps the token", async () => {
  await checkPushReceipts(
    [{ ticketId: "t1", token: GOOD }],
    fakeClient({ t1: { status: "error", message: "Unable to retrieve the FCM server key", details: { error: "InvalidCredentials" } } }),
  );
  expect(warn).toHaveBeenCalledWith("Expo push receipt error:", "InvalidCredentials", "-", "Unable to retrieve the FCM server key");
});

it("stays quiet for delivered receipts", async () => {
  await checkPushReceipts([{ ticketId: "t1", token: GOOD }], fakeClient({ t1: { status: "ok" } }));
  expect(warn).not.toHaveBeenCalled();
});

it("removes a token Expo says no longer belongs to a device", async () => {
  const user = await User.create({
    name: "Push Test", email: "push@test.pk", phone: "03001234567", password: "x",
    roles: ["CUSTOMER"], pushTokens: [{ token: DEAD, platform: "android" }],
  });
  await checkPushReceipts(
    [{ ticketId: "t9", token: DEAD }],
    fakeClient({ t9: { status: "error", message: "gone", details: { error: "DeviceNotRegistered" } } }),
  );
  const after = await User.findById(user._id).select("pushTokens");
  expect(after.pushTokens).toHaveLength(0);
});

it("never throws when Expo cannot be reached", async () => {
  const client = {
    chunkPushNotificationReceiptIds: (ids) => [ids],
    getPushNotificationReceiptsAsync: jest.fn().mockRejectedValue(new Error("network")),
  };
  await expect(checkPushReceipts([{ ticketId: "t1", token: GOOD }], client)).resolves.toBeUndefined();
});
