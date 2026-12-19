import { describe, it, expect } from "@jest/globals";
import mongoose from "mongoose";
import Status from "../../model/statusModel.js";
import BarberProfile from "../../model/barberProfileModel.js";
import {
  scoreFromHistory,
  calculateRisksForCustomers,
  calculateCustomerRiskScore,
  attachRisk,
} from "../../services/customer/riskStoreService.js";
import {
  seedNoShowHistory,
  RISK_PROFILES,
} from "../../scripts/seedNoShowHistory.js";

const id = () => new mongoose.Types.ObjectId();

describe("no-show risk score (P4-38)", () => {
  it("scores simple histories as documented", () => {
    expect(scoreFromHistory({}).score).toBe(10); // new customer
    expect(scoreFromHistory({}).newCustomer).toBe(true);
    expect(scoreFromHistory({ completed: 10 }).score).toBe(0);
    // 100 * 1 / (11 + 2) = 7.7 -> 8
    expect(scoreFromHistory({ completed: 10, noShows: 1 }).score).toBe(8);
    // + 8 when the no-show was in the last 30 days
    expect(scoreFromHistory({ completed: 10, noShows: 1, recentNoShows: 1 }).score).toBe(16);
    // 40 * 1 / (4 + 2) = 6.7 -> 7
    expect(scoreFromHistory({ completed: 3, lateCancels: 1 }).score).toBe(7);
  });

  it("stays between 0 and 100 and never reaches 100 after one no-show", () => {
    const worst = scoreFromHistory({ noShows: 1, recentNoShows: 1 });
    expect(worst.score).toBeLessThan(100);
    for (const n of [1, 5, 50, 500]) {
      const s = scoreFromHistory({ noShows: n, lateCancels: n, recentNoShows: n }).score;
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(100);
    }
  });

  it("loyalty points lower the score, at most 15", () => {
    const base = { completed: 2, noShows: 2, recentNoShows: 1 };
    expect(scoreFromHistory(base, 400).score).toBe(scoreFromHistory(base, 0).score - 10);
    expect(scoreFromHistory(base, 100000).score).toBe(scoreFromHistory(base, 0).score - 15);
    expect(scoreFromHistory({ completed: 5 }, 100000).score).toBe(0);
  });

  it("ranks the seeded customers reliable < occasional < risky", async () => {
    const [profileId, branch] = [id(), id()];
    await Promise.all(
      ["COMPLETED", "NO_SHOW", "CANCELLED"].map((name) => Status.create({ name, type: "BOOKING" })),
    );
    await BarberProfile.collection.insertOne({
      _id: profileId, userId: id(), currentBranchId: branch, deletedAt: null,
    });

    const customers = await seedNoShowHistory(String(profileId));
    const risks = await calculateRisksForCustomers(Object.values(customers));

    for (const profile of RISK_PROFILES) {
      expect(risks.get(String(customers[profile.key])).level).toBe(profile.expectLevel);
    }
    const score = (key) => risks.get(String(customers[key])).score;
    expect(score("reliable")).toBeLessThan(score("occasional"));
    expect(score("occasional")).toBeLessThan(score("risky"));
    expect(score("risky")).toBeLessThan(100);
    expect(score("new")).toBe(10);
    expect(risks.get(String(customers.risky)).factors).toMatchObject({
      noShows: 4, lateCancels: 1, recentNoShows: 1, finishedBookings: 8,
    });

    expect(await calculateCustomerRiskScore(customers.risky)).toBe(score("risky"));
    const [row] = await attachRisk([{ _id: id(), customerId: { _id: customers.risky } }]);
    expect(row).toMatchObject({ riskScore: score("risky"), riskLevel: "HIGH" });
  });

  it("returns null, not 0 / LOW, when no risk could be calculated", async () => {
    const [row] = await attachRisk([{ _id: id(), customerId: null }]);
    expect(row).toMatchObject({ riskScore: null, riskLevel: null, riskFactors: null });
  });
});
