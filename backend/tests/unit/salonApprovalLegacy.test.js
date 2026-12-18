import { describe, it, expect, afterEach } from "@jest/globals";
import mongoose from "mongoose";
import Branch from "../../model/branchModel.js";
import { approvedBranchFilter, isBranchApproved } from "../../config/branchVisibility.js";
import { buildInventory, applyAllowlist, rollbackFromBackup } from "../../scripts/reconcileSalonApproval.js";

const oid = () => new mongoose.Types.ObjectId();
const insert = (extra) => {
  const _id = oid();
  return Branch.collection.insertOne({ _id, ownerId: oid(), name: "S", deletedAt: null, ...extra }).then(() => _id);
};

afterEach(() => { delete process.env.BRANCH_APPROVAL_LEGACY_MODE; });

describe("legacy approval mode", () => {
  it("strict by default: a missing flag is not approved", () => {
    expect(isBranchApproved({})).toBe(false);
    expect(isBranchApproved({ approvalStatus: "APPROVED" })).toBe(true);
  });

  it("allow-missing treats only a missing flag as approved, never stored PENDING/REJECTED/DRAFT", async () => {
    process.env.BRANCH_APPROVAL_LEGACY_MODE = "allow-missing";
    expect(isBranchApproved({})).toBe(true);
    for (const status of ["PENDING", "REJECTED", "DRAFT"]) expect(isBranchApproved({ approvalStatus: status })).toBe(false);
    await insert({ name: "missing" });
    await insert({ name: "pending", approvalStatus: "PENDING" });
    const names = (await Branch.collection.find(approvedBranchFilter()).toArray()).map((b) => b.name);
    expect(names).toEqual(["missing"]);
  });
});

describe("reconciliation utility", () => {
  it("inventories by state without changing anything, then approves only the allowlist and rolls back", async () => {
    const legacy = await insert({ name: "legacy" });
    const applied = await insert({ name: "application", approvalStatus: "PENDING", submittedAt: new Date() });
    const rejected = await insert({ name: "rejected", approvalStatus: "REJECTED", submittedAt: new Date() });

    const inventory = await buildInventory();
    expect(inventory.counts).toMatchObject({ MISSING_STATUS: 1, PENDING: 1, REJECTED: 1 });
    expect(inventory.needsDecision.map((n) => n.branchId)).toEqual([String(legacy)]);
    expect(JSON.stringify(inventory)).not.toContain("legacy\""); // no names in the report

    // dry run changes nothing
    const dry = await applyAllowlist([legacy, applied, rejected]);
    expect(dry.approved).toEqual([String(legacy)]);
    expect((await Branch.collection.findOne({ _id: legacy })).approvalStatus).toBeUndefined();
    expect(dry.skipped.map((s) => s.reason)).toEqual(["NOT_LEGACY_PENDING", "NOT_LEGACY_REJECTED"]);

    const done = await applyAllowlist([legacy, applied], { apply: true });
    expect(done.approved).toEqual([String(legacy)]);
    expect((await Branch.collection.findOne({ _id: applied })).approvalStatus).toBe("PENDING");
    // idempotent
    expect((await applyAllowlist([legacy], { apply: true })).skipped[0].reason).toBe("ALREADY_APPROVED");

    const restored = await rollbackFromBackup(done.backup, { apply: true });
    expect(restored.restored).toEqual([String(legacy)]);
    expect((await Branch.collection.findOne({ _id: legacy })).approvalStatus).toBeUndefined();
  });
});
