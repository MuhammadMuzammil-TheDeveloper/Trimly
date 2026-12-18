import { describe, it, expect, beforeEach } from "@jest/globals";
import mongoose from "mongoose";
import Branch from "../../model/branchModel.js";
import {
  registerSalon,
  updateSalonPolicy,
} from "../../services/owner/ownerSalonBarberService.js";

const ownerId = new mongoose.Types.ObjectId();
const branchId = new mongoose.Types.ObjectId();

const storedPolicy = async () =>
  (await Branch.collection.findOne({ _id: branchId })).policy;

beforeEach(async () => {
  // Raw insert: only ownership and the policy matter here.
  await Branch.collection.insertOne({
    _id: branchId,
    ownerId,
    approvalStatus: "APPROVED",
    deletedAt: null,
    policy: {
      allowBarberToggle: false,
      maxBreakMinutesPerDay: 60,
      minBreakDuration: 15,
    },
  });
});

describe("owner break policy validation", () => {
  const update = (payload) =>
    updateSalonPolicy(String(ownerId), String(branchId), payload);

  it("allows raising the daily limit", async () => {
    await update({ maxBreakMinutesPerDay: 180 });

    expect((await storedPolicy()).maxBreakMinutesPerDay).toBe(180);
  });

  it("rejects a minimum longer than a single break can be", async () => {
    await update({ maxBreakMinutesPerDay: 180 });

    await expect(update({ minBreakDuration: 70 })).rejects.toThrow(
      "INVALID_BREAK_POLICY",
    );
    expect((await storedPolicy()).minBreakDuration).toBe(15);
  });

  it("rejects a daily limit below the minimum break", async () => {
    await update({ minBreakDuration: 30 });

    await expect(update({ maxBreakMinutesPerDay: 20 })).rejects.toThrow(
      "INVALID_BREAK_POLICY",
    );
  });

  it("applies the same rule when a salon is registered", async () => {
    await expect(
      registerSalon(String(ownerId), {
        name: "Test Salon",
        policy: { minBreakDuration: 90 },
      }),
    ).rejects.toThrow("INVALID_BREAK_POLICY");
  });
});
