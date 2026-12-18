// Reconciles salons that existed BEFORE per-salon review (P: salon registration).
//
// It never runs by itself and never guesses. Dry run is the default and only
// prints counts and salon ids (no names, owners, phones or CNICs).
//
//   node scripts/reconcileSalonApproval.js
//       inventory of every salon by its stored review state
//   node scripts/reconcileSalonApproval.js --apply --allowlist salons.json --backup backup.json
//       approves ONLY the ids in the team-reviewed allowlist (a JSON array of
//       salon ids) and only if they are legacy records; writes a backup first
//   node scripts/reconcileSalonApproval.js --rollback backup.json [--apply]
//       shows (or, with --apply, performs) the restore of that backup
//
// Re-running is safe: salons that are already approved are skipped.
import { pathToFileURL } from "url";
import fs from "fs";
import mongoose from "mongoose";
import { BLOCKING_STATUSES, HOLD_STATUSES } from "../config/bookingRules.js";

export const LEGACY_REASON = "legacy reconciliation (team allowlist)";

const branches = () => mongoose.connection.collection("branches");
const bookings = () => mongoose.connection.collection("bookings");
const statuses = () => mongoose.connection.collection("statuses");

// A salon is "legacy" when it was never part of the application flow: it has
// no review state at all, or a PENDING state that was only a schema default
// (an application always records submittedAt).
const isLegacy = (b) =>
  !b.approvalStatus || (b.approvalStatus === "PENDING" && !b.submittedAt);

const classify = (b) => {
  if (!b.approvalStatus) return "MISSING_STATUS";
  if (isLegacy(b)) return "LEGACY_PENDING";
  return b.approvalStatus; // DRAFT | PENDING | APPROVED | REJECTED
};

const activeStatusIds = async () => {
  const names = [...BLOCKING_STATUSES, ...HOLD_STATUSES];
  const rows = await statuses().find({ type: "BOOKING", name: { $in: names } }).project({ _id: 1 }).toArray();
  return rows.map((r) => r._id);
};

// Counts per state, and the legacy salons that need a decision.
export const buildInventory = async () => {
  const docs = await branches()
    .find({ deletedAt: null })
    .project({ approvalStatus: 1, submittedAt: 1, ownerId: 1 })
    .toArray();
  const activeIds = await activeStatusIds();
  const now = new Date();

  const counts = {};
  const needsDecision = [];
  for (const doc of docs) {
    const kind = classify(doc);
    counts[kind] = (counts[kind] || 0) + 1;
    if (!isLegacy(doc)) continue;

    const activeAppointments = await bookings().countDocuments({
      branchId: doc._id,
      statusId: { $in: activeIds },
      bookingDate: { $gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) },
    });
    const owner = await mongoose.connection
      .collection("users")
      .findOne({ _id: doc.ownerId }, { projection: { "salonApproval.status": 1, deletedAt: 1 } });
    needsDecision.push({
      branchId: String(doc._id),
      kind,
      activeAppointments,
      ownerAccountActive: Boolean(owner && !owner.deletedAt),
      // Hint only. An owner-level approval alone is NOT evidence for the salon.
      ownerLevelStatus: owner?.salonApproval?.status ?? null,
    });
  }
  return {
    total: docs.length,
    counts,
    needsDecision,
    withActiveAppointments: needsDecision.filter((n) => n.activeAppointments > 0).length,
  };
};

// Approves allowlisted legacy salons. `apply: false` only reports.
export const applyAllowlist = async (allowlist, { apply = false, now = new Date() } = {}) => {
  const ids = [...new Set(allowlist.map(String))].filter((id) => mongoose.Types.ObjectId.isValid(id));
  const result = { approved: [], skipped: [], backup: [] };

  for (const id of ids) {
    const doc = await branches().findOne({ _id: new mongoose.Types.ObjectId(id), deletedAt: null });
    if (!doc) { result.skipped.push({ branchId: id, reason: "NOT_FOUND" }); continue; }
    if (doc.approvalStatus === "APPROVED") { result.skipped.push({ branchId: id, reason: "ALREADY_APPROVED" }); continue; }
    if (!isLegacy(doc)) { result.skipped.push({ branchId: id, reason: `NOT_LEGACY_${doc.approvalStatus}` }); continue; }

    result.backup.push({ branchId: id, previousStatus: doc.approvalStatus ?? null });
    if (apply) {
      await branches().updateOne(
        { _id: doc._id, approvalStatus: doc.approvalStatus ?? null },
        {
          $set: { approvalStatus: "APPROVED", reviewedAt: now },
          $push: { reviewHistory: { decision: "APPROVED", reason: LEGACY_REASON, reviewedAt: now } },
        },
      );
    }
    result.approved.push(id);
  }
  return result;
};

// Restores what applyAllowlist changed, only where nothing changed since.
export const rollbackFromBackup = async (backup, { apply = false } = {}) => {
  const result = { restored: [], skipped: [] };
  for (const entry of backup) {
    const doc = await branches().findOne({ _id: new mongoose.Types.ObjectId(entry.branchId) });
    const last = doc?.reviewHistory?.at(-1);
    if (!doc || doc.approvalStatus !== "APPROVED" || last?.reason !== LEGACY_REASON) {
      result.skipped.push({ branchId: entry.branchId, reason: "CHANGED_SINCE" });
      continue;
    }
    if (apply) {
      const update = {
        $pop: { reviewHistory: 1 },
        $unset: { reviewedAt: "" },
      };
      if (entry.previousStatus) update.$set = { approvalStatus: entry.previousStatus };
      else update.$unset.approvalStatus = "";
      await branches().updateOne({ _id: doc._id }, update);
    }
    result.restored.push(entry.branchId);
  }
  return result;
};

const arg = (name) => {
  const i = process.argv.indexOf(name);
  return i === -1 ? null : process.argv[i + 1] ?? true;
};

const main = async () => {
  await import("../config/env.js");
  await mongoose.connect(process.env.MONGO_URI);
  const apply = process.argv.includes("--apply");

  if (arg("--rollback")) {
    const backup = JSON.parse(fs.readFileSync(arg("--rollback"), "utf8"));
    console.log(JSON.stringify(await rollbackFromBackup(backup, { apply }), null, 2));
    if (!apply) console.log("Dry run only. Add --apply to restore.");
    return;
  }

  if (apply) {
    const allowlistFile = arg("--allowlist");
    const backupFile = arg("--backup");
    if (!allowlistFile || !backupFile) {
      throw new Error("--apply needs --allowlist <file> and --backup <file>");
    }
    const allowlist = JSON.parse(fs.readFileSync(allowlistFile, "utf8"));
    if (!Array.isArray(allowlist)) throw new Error("The allowlist must be a JSON array of salon ids");

    // The backup is written BEFORE any change.
    const plan = await applyAllowlist(allowlist, { apply: false });
    fs.writeFileSync(backupFile, JSON.stringify(plan.backup, null, 2));
    const done = await applyAllowlist(allowlist, { apply: true });
    console.log(JSON.stringify({ approved: done.approved.length, skipped: done.skipped, backupFile }, null, 2));
    return;
  }

  console.log(JSON.stringify(await buildInventory(), null, 2));
  console.log("\nDry run only: nothing was changed.");
};

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main()
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
}
