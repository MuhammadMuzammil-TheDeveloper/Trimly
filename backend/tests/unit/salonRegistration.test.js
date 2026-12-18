import { describe, it, expect, beforeAll, afterAll, beforeEach } from "@jest/globals";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "../../model/userModel.js";
import Branch from "../../model/branchModel.js";
import ownerRoute from "../../route/ownerRoute.js";
import adminRoute from "../../route/adminRoute.js";
import customerRoute from "../../route/customerRoute.js";
import { driver } from "../../services/media/mediaStorage.js";
import { buildInitialSalonApproval } from "../../config/salonApproval.js";

let server;
let base;
const uploaded = [];
const destroyed = [];
let originalDriver;

// A real 1x1 PNG (magic bytes are checked on the server).
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

beforeAll(async () => {
  process.env.JWT_ACCESS_SECRET ||= "test-secret";
  process.env.CLOUDINARY_CLOUD_NAME = "test";
  process.env.CLOUDINARY_API_KEY = "test";
  process.env.CLOUDINARY_API_SECRET = "test";
  originalDriver = { ...driver };
  driver.upload = async (_buf, { applicationId, purpose, isPrivate }) => {
    const publicId = `fake/${applicationId}/${purpose}/${uploaded.length}`;
    uploaded.push(publicId);
    return { publicId, format: "png", bytes: 70, url: isPrivate ? null : `https://img.test/${publicId}` };
  };
  driver.destroy = async (photo) => { destroyed.push(photo.publicId); };
  driver.read = async () => ({ buffer: PNG, contentType: "image/png" });

  const app = express();
  app.use(express.json());
  app.use("/api/owner", ownerRoute);
  app.use("/api/admin", adminRoute);
  app.use("/api/customer", customerRoute);
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(async () => {
  Object.assign(driver, originalDriver);
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => { uploaded.length = 0; destroyed.length = 0; });

let n = 0;
const makeUser = async (roles, extra = {}) => {
  n += 1;
  const _id = new mongoose.Types.ObjectId();
  await User.collection.insertOne({
    _id,
    email: `u${n}@test.local`,
    phone: `0300000${String(1000 + n)}`.slice(0, 11),
    cnic: "42101-1234567-1",
    roles,
    isVerified: true,
    deletedAt: null,
    salonApproval: roles.includes("SALON_OWNER") ? buildInitialSalonApproval(roles) : undefined,
    ...extra,
  });
  return { id: String(_id), roles };
};

const call = async (user, method, path, body, form) => {
  const token = jwt.sign({ id: user.id, roles: user.roles }, process.env.JWT_ACCESS_SECRET);
  const headers = { Authorization: `Bearer ${token}` };
  let payload;
  if (form) payload = form;
  else if (body !== undefined) { headers["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
  const response = await fetch(base + path, { method, headers, body: payload });
  const type = response.headers.get("content-type") || "";
  return { status: response.status, body: type.includes("json") ? await response.json() : null, type };
};

const photoForm = (purpose, revision, bytes = PNG, name = "a.png", mime = "image/png") => {
  const f = new FormData();
  f.append("purpose", purpose);
  f.append("revision", String(revision));
  f.append("photo", new Blob([bytes], { type: mime }), name);
  return f;
};

const validFields = {
  name: "Glow Studio",
  address: "Shop 4, Main Road",
  area: "Clifton",
  city: "Karachi",
  location: { type: "Point", coordinates: [67.03, 24.81] },
};

// owner + draft application with every field and a storefront photo
const completeDraft = async (owner, fields = {}) => {
  const started = await call(owner, "POST", "/api/owner/salon-applications", {});
  const id = started.body.data._id;
  let revision = started.body.data.revision;
  const saved = await call(owner, "PATCH", `/api/owner/salon-applications/${id}`, { revision, ...validFields, ...fields });
  revision = saved.body.data.revision;
  const photo = await call(owner, "POST", `/api/owner/salon-applications/${id}/photos`, undefined, photoForm("STOREFRONT", revision));
  revision = photo.body.data.application.revision;
  return { id, revision };
};

describe("owner application flow", () => {
  it("a new owner with zero salons can onboard and sees an empty salon list", async () => {
    const owner = await makeUser(["SALON_OWNER"]);
    const list = await call(owner, "GET", "/api/owner/salons");
    expect(list.status).toBe(200);
    expect(list.body.data).toEqual({ total: 0, salons: [] });
    const started = await call(owner, "POST", "/api/owner/salon-applications", {});
    expect(started.status).toBe(201);
    expect(started.body.data.approvalStatus).toBe("DRAFT");
    // a draft is not an operating salon
    expect((await call(owner, "GET", "/api/owner/salons")).body.data.total).toBe(0);
  });

  it("is idempotent for the same client request key and owner-scoped", async () => {
    const a = await makeUser(["SALON_OWNER"]);
    const b = await makeUser(["SALON_OWNER"]);
    const one = await call(a, "POST", "/api/owner/salon-applications", { clientRequestKey: "request-key-0001" });
    const two = await call(a, "POST", "/api/owner/salon-applications", { clientRequestKey: "request-key-0001" });
    const other = await call(b, "POST", "/api/owner/salon-applications", { clientRequestKey: "request-key-0001" });
    expect(one.status).toBe(201);
    expect(two.status).toBe(200);
    expect(two.body.data._id).toBe(one.body.data._id);
    expect(other.body.data._id).not.toBe(one.body.data._id);
  });

  it("rejects forged server-owned fields and invalid input", async () => {
    const owner = await makeUser(["SALON_OWNER"]);
    const { body } = await call(owner, "POST", "/api/owner/salon-applications", {});
    const id = body.data._id;
    const url = `/api/owner/salon-applications/${id}`;
    const r = body.data.revision;
    for (const forged of [{ ownerId: "x" }, { approvalStatus: "APPROVED" }, { cnic: "1" }, { reviewedBy: "x" }]) {
      expect((await call(owner, "PATCH", url, { revision: r, ...forged })).status).toBe(400);
    }
    const dup = [{ dayOfWeek: "MONDAY", openTime: "09:00", closeTime: "18:00" }, { dayOfWeek: "MONDAY", openTime: "10:00", closeTime: "17:00" }];
    const backwards = [{ dayOfWeek: "TUESDAY", openTime: "18:00", closeTime: "09:00" }];
    expect((await call(owner, "PATCH", url, { revision: r, openingHours: backwards })).status).toBe(400);
    expect((await call(owner, "PATCH", url, { revision: r, openingHours: dup })).status).toBe(400);
    expect((await call(owner, "PATCH", url, { revision: r, businessPhone: "123" })).status).toBe(400);
    expect((await call(owner, "PATCH", url, { revision: r, location: { type: "Point", coordinates: [200, 95] } })).status).toBe(400);
  });

  it("refuses to submit an incomplete application with the missing fields", async () => {
    const owner = await makeUser(["SALON_OWNER"]);
    const { body } = await call(owner, "POST", "/api/owner/salon-applications", { name: "Only Name" });
    const res = await call(owner, "POST", `/api/owner/salon-applications/${body.data._id}/submit`, { revision: body.data.revision });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("MISSING_FIELDS");
    expect(res.body.error.details.missingFields).toEqual(
      expect.arrayContaining(["address", "area", "location", "storefrontPhoto"]),
    );
    const after = await Branch.collection.findOne({ _id: new mongoose.Types.ObjectId(body.data._id) });
    expect(after.approvalStatus).toBe("DRAFT");
  });

  it("validates uploads: content, size, purpose and ownership", async () => {
    const owner = await makeUser(["SALON_OWNER"]);
    const stranger = await makeUser(["SALON_OWNER"]);
    const { body } = await call(owner, "POST", "/api/owner/salon-applications", {});
    const url = `/api/owner/salon-applications/${body.data._id}/photos`;
    const r = body.data.revision;
    // a text file renamed .png is not an image
    expect((await call(owner, "POST", url, undefined, photoForm("STOREFRONT", r, Buffer.from("not an image at all"), "x.png"))).status).toBe(415);
    expect((await call(owner, "POST", url, undefined, photoForm("STOREFRONT", r, Buffer.alloc(6 * 1024 * 1024, 1)))).status).toBe(413);
    expect((await call(owner, "POST", url, undefined, photoForm("PASSPORT", r))).status).toBe(400);
    // another owner gets the same answer as a missing application, and nothing is uploaded
    expect((await call(stranger, "POST", url, undefined, photoForm("STOREFRONT", r))).status).toBe(404);
    expect(uploaded).toHaveLength(0);
  });

  it("keeps the storefront photo private and serves it only to its owner and an admin", async () => {
    const owner = await makeUser(["SALON_OWNER"]);
    const other = await makeUser(["SALON_OWNER"]);
    const admin = await makeUser(["ADMIN"]);
    const { id, revision } = await completeDraft(owner);
    const detail = await call(owner, "GET", `/api/owner/salon-applications/${id}`);
    const photo = detail.body.data.photos[0];
    // drafts are not in the admin's reach; the admin sees it once submitted
    expect((await call(admin, "GET", `/api/admin/salon-applications/${id}/photos/${photo.assetId}/content`)).status).toBe(404);
    await call(owner, "POST", `/api/owner/salon-applications/${id}/submit`, { revision });
    expect(photo.isPrivate).toBe(true);
    expect(photo.url).toBeUndefined();
    expect(JSON.stringify(detail.body)).not.toContain("fake/");
    const own = await call(owner, "GET", `/api/owner/salon-applications/${id}/photos/${photo.assetId}/content`);
    expect(own.status).toBe(200);
    expect(own.type).toContain("image/png");
    expect((await call(other, "GET", `/api/owner/salon-applications/${id}/photos/${photo.assetId}/content`)).status).toBe(404);
    expect((await call(admin, "GET", `/api/admin/salon-applications/${id}/photos/${photo.assetId}/content`)).status).toBe(200);
  });

  it("replaces the storefront safely: the old image is removed only after the new one is saved", async () => {
    const owner = await makeUser(["SALON_OWNER"]);
    const { id, revision } = await completeDraft(owner);
    const first = uploaded[0];
    const res = await call(owner, "POST", `/api/owner/salon-applications/${id}/photos`, undefined, photoForm("STOREFRONT", revision));
    expect(res.status).toBe(201);
    expect(destroyed).toEqual([first]);
    // stale revision: the new asset is cleaned up, the stored one is untouched
    const before = uploaded.length;
    const stale = await call(owner, "POST", `/api/owner/salon-applications/${id}/photos`, undefined, photoForm("STOREFRONT", revision));
    expect(stale.status).toBe(409);
    expect(uploaded.length).toBe(before); // blocked before any upload
  });

  it("fails safely when media storage is not configured", async () => {
    const owner = await makeUser(["SALON_OWNER"]);
    const { body } = await call(owner, "POST", "/api/owner/salon-applications", {});
    const saved = process.env.CLOUDINARY_CLOUD_NAME;
    delete process.env.CLOUDINARY_CLOUD_NAME;
    try {
      const res = await call(owner, "POST", `/api/owner/salon-applications/${body.data._id}/photos`, undefined, photoForm("STOREFRONT", body.data.revision));
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe("MEDIA_NOT_CONFIGURED");
    } finally {
      process.env.CLOUDINARY_CLOUD_NAME = saved;
    }
  });
});

describe("review workflow", () => {
  it("submit -> reject -> correct -> resubmit -> approve, with the same application id", async () => {
    const owner = await makeUser(["SALON_OWNER"]);
    const admin = await makeUser(["ADMIN"]);
    const { id, revision } = await completeDraft(owner);

    const submitted = await call(owner, "POST", `/api/owner/salon-applications/${id}/submit`, { revision });
    expect(submitted.status).toBe(200);
    expect(submitted.body.data.approvalStatus).toBe("PENDING");

    // locked while under review
    const locked = await call(owner, "PATCH", `/api/owner/salon-applications/${id}`, { revision: submitted.body.data.revision, name: "Changed" });
    expect(locked.status).toBe(409);
    expect(locked.body.error.code).toBe("APPLICATION_LOCKED");
    expect((await call(owner, "POST", `/api/owner/salon-applications/${id}/photos`, undefined, photoForm("COVER", submitted.body.data.revision))).status).toBe(409);

    const queue = await call(admin, "GET", "/api/admin/salon-applications?status=PENDING");
    expect(queue.body.data.pagination.total).toBe(1);
    expect(queue.body.data.applications[0].owner.cnic).toBe("*****-*******-1"); // masked in lists
    const detail = await call(admin, "GET", `/api/admin/salon-applications/${id}`);
    expect(detail.body.data.owner.cnic).toBe("42101-1234567-1"); // full only in detail

    const reasonless = await call(admin, "PATCH", `/api/admin/salon-applications/${id}/reject`, { revision: detail.body.data.revision });
    expect(reasonless.status).toBe(400);
    const rejected = await call(admin, "PATCH", `/api/admin/salon-applications/${id}/reject`, { revision: detail.body.data.revision, rejectionReason: "  Storefront photo is unclear  " });
    expect(rejected.status).toBe(200);
    expect(rejected.body.data.rejectionReason).toBe("Storefront photo is unclear");

    // the same decision again is a safe 409
    const again = await call(admin, "PATCH", `/api/admin/salon-applications/${id}/reject`, { revision: detail.body.data.revision, rejectionReason: "Second try" });
    expect(again.status).toBe(409);

    const mine = await call(owner, "GET", `/api/owner/salon-applications/${id}`);
    expect(mine.body.data.approvalStatus).toBe("REJECTED");
    expect(mine.body.data.rejectionReason).toBe("Storefront photo is unclear");
    expect(mine.body.data.canEdit).toBe(true);

    const fixed = await call(owner, "PATCH", `/api/owner/salon-applications/${id}`, { revision: mine.body.data.revision, name: "Glow Studio Clifton" });
    expect(fixed.status).toBe(200);
    const resubmitted = await call(owner, "POST", `/api/owner/salon-applications/${id}/submit`, { revision: fixed.body.data.revision });
    expect(resubmitted.body.data.approvalStatus).toBe("PENDING");
    expect(resubmitted.body.data.rejectionReason).toBeNull();

    // approving the old revision is refused
    const stale = await call(admin, "PATCH", `/api/admin/salon-applications/${id}/approve`, { revision: detail.body.data.revision });
    expect(stale.status).toBe(409);
    const fresh = await call(admin, "GET", `/api/admin/salon-applications/${id}`);
    expect(fresh.body.data.reviewHistory).toHaveLength(1);
    const approved = await call(admin, "PATCH", `/api/admin/salon-applications/${id}/approve`, { revision: fresh.body.data.revision });
    expect(approved.status).toBe(200);
    expect(approved.body.data.approvalStatus).toBe("APPROVED");
    expect(approved.body.data.reviewHistory).toHaveLength(2);

    const salons = await call(owner, "GET", "/api/owner/salons");
    expect(salons.body.data.total).toBe(1);
    expect(salons.body.data.salons[0]).toMatchObject({ _id: id, approvalStatus: "APPROVED", name: "Glow Studio Clifton" });
    // approved salons cannot be changed through the application routes
    expect((await call(owner, "PATCH", `/api/owner/salon-applications/${id}`, { revision: 99, name: "Other Name" })).status).toBe(409);
    // the first approval also settles the owner-level flag (one approval only)
    const user = await User.collection.findOne({ _id: new mongoose.Types.ObjectId(owner.id) });
    expect(user.salonApproval.status).toBe("APPROVED");
  });

  it("only an admin decides, never the owner, and an admin cannot approve their own salon", async () => {
    const owner = await makeUser(["SALON_OWNER"]);
    const both = await makeUser(["SALON_OWNER", "ADMIN"]);
    const admin = await makeUser(["ADMIN"]);
    const mine = await completeDraft(owner);
    await call(owner, "POST", `/api/owner/salon-applications/${mine.id}/submit`, { revision: mine.revision });
    const rev = (await call(admin, "GET", `/api/admin/salon-applications/${mine.id}`)).body.data.revision;
    expect((await call(owner, "PATCH", `/api/admin/salon-applications/${mine.id}/approve`, { revision: rev })).status).toBe(403);

    const own = await completeDraft(both);
    await call(both, "POST", `/api/owner/salon-applications/${own.id}/submit`, { revision: own.revision });
    const ownRev = (await call(admin, "GET", `/api/admin/salon-applications/${own.id}`)).body.data.revision;
    const self = await call(both, "PATCH", `/api/admin/salon-applications/${own.id}/approve`, { revision: ownRev });
    expect(self.status).toBe(403);
    expect(self.body.error.code).toBe("SELF_APPROVAL_FORBIDDEN");
    expect((await Branch.collection.findOne({ _id: new mongoose.Types.ObjectId(own.id) })).approvalStatus).toBe("PENDING");
  });

  it("lets only one of two racing approvals win", async () => {
    const owner = await makeUser(["SALON_OWNER"]);
    const admin = await makeUser(["ADMIN"]);
    const { id, revision } = await completeDraft(owner);
    await call(owner, "POST", `/api/owner/salon-applications/${id}/submit`, { revision });
    const rev = (await call(admin, "GET", `/api/admin/salon-applications/${id}`)).body.data.revision;
    const results = await Promise.all([
      call(admin, "PATCH", `/api/admin/salon-applications/${id}/approve`, { revision: rev }),
      call(admin, "PATCH", `/api/admin/salon-applications/${id}/reject`, { revision: rev, rejectionReason: "Not acceptable" }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const doc = await Branch.collection.findOne({ _id: new mongoose.Types.ObjectId(id) });
    expect(doc.reviewHistory).toHaveLength(1);
  });

  it("filters the admin queue by status and search before paging", async () => {
    const admin = await makeUser(["ADMIN"]);
    for (const name of ["Alpha Cuts", "Beta Cuts", "Gamma Cuts"]) {
      const owner = await makeUser(["SALON_OWNER"]);
      const { id, revision } = await completeDraft(owner, { name });
      await call(owner, "POST", `/api/owner/salon-applications/${id}/submit`, { revision });
    }
    const draftOwner = await makeUser(["SALON_OWNER"]);
    await call(draftOwner, "POST", "/api/owner/salon-applications", { name: "Hidden Draft" });

    const page = await call(admin, "GET", "/api/admin/salon-applications?status=PENDING&page=1&limit=2");
    expect(page.body.data.pagination).toMatchObject({ total: 3, totalPages: 2, hasNextPage: true });
    expect(page.body.data.applications).toHaveLength(2);
    const search = await call(admin, "GET", "/api/admin/salon-applications?search=beta");
    expect(search.body.data.pagination.total).toBe(1);
    const all = await call(admin, "GET", "/api/admin/salon-applications?status=ALL");
    expect(JSON.stringify(all.body)).not.toContain("Hidden Draft");
  });
});

describe("multi-salon owner and public visibility", () => {
  it("a pending or rejected second salon never disables the first approved one", async () => {
    const owner = await makeUser(["SALON_OWNER"]);
    const admin = await makeUser(["ADMIN"]);
    const a = await completeDraft(owner, { name: "Salon A" });
    await call(owner, "POST", `/api/owner/salon-applications/${a.id}/submit`, { revision: a.revision });
    const aRev = (await call(admin, "GET", `/api/admin/salon-applications/${a.id}`)).body.data.revision;
    await call(admin, "PATCH", `/api/admin/salon-applications/${a.id}/approve`, { revision: aRev });

    const b = await completeDraft(owner, { name: "Salon B" });
    await call(owner, "POST", `/api/owner/salon-applications/${b.id}/submit`, { revision: b.revision });
    const bRev = (await call(admin, "GET", `/api/admin/salon-applications/${b.id}`)).body.data.revision;
    await call(admin, "PATCH", `/api/admin/salon-applications/${b.id}/reject`, { revision: bRev, rejectionReason: "Pin is wrong" });

    // A keeps working; B is blocked from operational APIs but still listed as an application
    expect((await call(owner, "GET", `/api/owner/salons`)).body.data.salons.map((s) => s.name)).toEqual(["Salon A"]);
    expect((await call(owner, "GET", `/api/owner/reviews?branchId=${a.id}`)).status).toBe(200);
    const blocked = await call(owner, "GET", `/api/owner/reviews?branchId=${b.id}`);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe("BRANCH_NOT_APPROVED");
    const apps = await call(owner, "GET", "/api/owner/salon-applications");
    expect(apps.body.data.applications.map((x) => x.approvalStatus).sort()).toEqual(["APPROVED", "REJECTED"]);

    // another owner cannot read or change this owner's application
    const stranger = await makeUser(["SALON_OWNER"]);
    expect((await call(stranger, "GET", `/api/owner/salon-applications/${b.id}`)).status).toBe(404);
    expect((await call(stranger, "PATCH", `/api/owner/salon-applications/${b.id}`, { revision: 1, name: "Other Name" })).status).toBe(404);
  });

  it("only approved salons are visible to customers, by id and in lists", async () => {
    const owner = await makeUser(["SALON_OWNER"]);
    const customer = await makeUser(["CUSTOMER"]);
    const admin = await makeUser(["ADMIN"]);
    const names = {};
    for (const name of ["Visible Salon", "Waiting Salon"]) {
      const d = await completeDraft(owner, { name });
      names[name] = d.id;
      await call(owner, "POST", `/api/owner/salon-applications/${d.id}/submit`, { revision: d.revision });
    }
    const rev = (await call(admin, "GET", `/api/admin/salon-applications/${names["Visible Salon"]}`)).body.data.revision;
    await call(admin, "PATCH", `/api/admin/salon-applications/${names["Visible Salon"]}/approve`, { revision: rev });

    const list = await call(customer, "GET", "/api/customer/salons");
    const listed = JSON.stringify(list.body);
    expect(listed).toContain("Visible Salon");
    expect(listed).not.toContain("Waiting Salon");
    expect((await call(customer, "GET", `/api/customer/salons/${names["Visible Salon"]}`)).status).toBe(200);
    const hidden = await call(customer, "GET", `/api/customer/salons/${names["Waiting Salon"]}`);
    expect(hidden.status).toBe(404);
    // no private data on the public detail
    const detail = JSON.stringify((await call(customer, "GET", `/api/customer/salons/${names["Visible Salon"]}`)).body);
    expect(detail).not.toContain("fake/");
    expect(detail).not.toContain("cnic");
    expect(detail).not.toContain("reviewHistory");
  });

  it("owner route access: customers cannot use application routes", async () => {
    const customer = await makeUser(["CUSTOMER"]);
    expect((await call(customer, "POST", "/api/owner/salon-applications", {})).status).toBe(403);
    const admin = await makeUser(["ADMIN"]);
    expect((await call(admin, "GET", "/api/owner/salon-applications")).status).toBe(403);
    const owner = await makeUser(["SALON_OWNER"]);
    expect((await call(owner, "GET", "/api/admin/salon-applications")).status).toBe(403);
  });

  it("legacy POST /api/owner/salon never reports success for an incomplete submission", async () => {
    const owner = await makeUser(["SALON_OWNER"]);
    const res = await call(owner, "POST", "/api/owner/salon", validFields);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("MISSING_FIELDS");
    expect(res.body.error.details.missingFields).toContain("storefrontPhoto");
    expect(await Branch.countDocuments({ ownerId: owner.id })).toBe(0);

    const { id } = await completeDraft(owner);
    const ok = await call(owner, "POST", "/api/owner/salon", { ...validFields, applicationId: id });
    expect(ok.status).toBe(201);
    expect(ok.body.data).toMatchObject({ _id: id, approvalStatus: "PENDING", name: "Glow Studio" });
  });
});

describe("persistence and legacy rules", () => {
  it("persists the owner-level salonApproval flag through Mongoose", async () => {
    const created = await User.create({
      name: "Owner One",
      email: "round@gmail.com",
      phone: "03001230000",
      cnic: "42101-1234567-1",
      password: "Password1!",
      roles: ["SALON_OWNER"],
      salonApproval: buildInitialSalonApproval(["SALON_OWNER"]),
    });
    const stored = await User.collection.findOne({ _id: created._id });
    expect(stored.salonApproval.status).toBe("NOT_STARTED");
  });

  it("a legacy branch without an approval flag is not public in strict mode", async () => {
    const customer = await makeUser(["CUSTOMER"]);
    const _id = new mongoose.Types.ObjectId();
    await Branch.collection.insertOne({ _id, name: "Old Salon", address: "x", area: "y", city: "z", ownerId: new mongoose.Types.ObjectId(), isOpen: true, deletedAt: null });
    expect((await call(customer, "GET", `/api/customer/salons/${_id}`)).status).toBe(404);
  });
});

describe("review fixes", () => {
  it("a policy change on an unapproved salon is 403, not 500", async () => {
    const owner = await makeUser(["SALON_OWNER"]);
    const { id } = await completeDraft(owner);
    const res = await call(owner, "PUT", `/api/owner/salon/${id}/policy`, { minBreakDuration: 20 });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("BRANCH_NOT_APPROVED");
  });

  it("guards path-parameter routes of an unapproved salon (service id only)", async () => {
    const owner = await makeUser(["SALON_OWNER"]);
    const { id } = await completeDraft(owner);
    const serviceId = new mongoose.Types.ObjectId();
    await mongoose.connection.collection("services").insertOne({ _id: serviceId, branchId: new mongoose.Types.ObjectId(id), name: "Cut", price: 100, durationMinutes: 30, isActive: true, deletedAt: null });
    const res = await call(owner, "PUT", `/api/owner/services/${serviceId}`, { price: 200 });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("BRANCH_NOT_APPROVED");
  });

  it("refuses to submit without a city (no silent default)", async () => {
    const owner = await makeUser(["SALON_OWNER"]);
    const started = await call(owner, "POST", "/api/owner/salon-applications", {});
    expect(started.body.data.city).toBeNull();
    expect(started.body.data.missingFields).toContain("city");
    const { city, ...rest } = validFields;
    const saved = await call(owner, "PATCH", `/api/owner/salon-applications/${started.body.data._id}`, { revision: started.body.data.revision, ...rest });
    const up = await call(owner, "POST", `/api/owner/salon-applications/${started.body.data._id}/photos`, undefined, photoForm("STOREFRONT", saved.body.data.revision));
    const submit = await call(owner, "POST", `/api/owner/salon-applications/${started.body.data._id}/submit`, { revision: up.body.data.application.revision });
    expect(submit.status).toBe(400);
    expect(submit.body.error.details.missingFields).toEqual(["city"]);
  });

  it("hides price, rating and reviews of an unapproved salon's service and barber", async () => {
    const customer = await makeUser(["CUSTOMER"]);
    const branch = new mongoose.Types.ObjectId();
    const service = new mongoose.Types.ObjectId();
    const profile = new mongoose.Types.ObjectId();
    const barberUser = new mongoose.Types.ObjectId();
    await mongoose.connection.collection("branches").insertOne({ _id: branch, name: "Pending", approvalStatus: "PENDING", ownerId: new mongoose.Types.ObjectId(), deletedAt: null });
    await mongoose.connection.collection("services").insertOne({ _id: service, branchId: branch, name: "Cut", price: 100, durationMinutes: 30, isActive: true, deletedAt: null });
    await mongoose.connection.collection("users").insertOne({ _id: barberUser, name: "Barber One", roles: ["BARBER"], deletedAt: null });
    await mongoose.connection.collection("barberprofiles").insertOne({ _id: profile, userId: barberUser, currentBranchId: branch, deletedAt: null });
    for (const path of [`/api/customer/services/${service}/price`, `/api/customer/barbers/${profile}/rating`, `/api/customer/barbers/${profile}/reviews`]) {
      expect((await call(customer, "GET", path)).status).toBe(404);
    }
    await mongoose.connection.collection("branches").updateOne({ _id: branch }, { $set: { approvalStatus: "APPROVED" } });
    for (const path of [`/api/customer/services/${service}/price`, `/api/customer/barbers/${profile}/rating`, `/api/customer/barbers/${profile}/reviews`]) {
      const res = await call(customer, "GET", path);
      expect([path, res.status]).toEqual([path, 200]);
    }
  });

  it("clears optional fields", async () => {
    const owner = await makeUser(["SALON_OWNER"]);
    const { body } = await call(owner, "POST", "/api/owner/salon-applications", { businessPhone: "03001234567", salonType: "MEN", description: "hello" });
    const url = `/api/owner/salon-applications/${body.data._id}`;
    let rev = body.data.revision;
    for (const change of [{ businessPhone: null }, { salonType: null }, { description: "" }]) {
      const res = await call(owner, "PATCH", url, { revision: rev, ...change });
      expect(res.status).toBe(200);
      rev = res.body.data.revision;
    }
    const stored = await Branch.collection.findOne({ _id: new mongoose.Types.ObjectId(body.data._id) });
    expect(stored.businessPhone).toBeUndefined();
    expect(stored.salonType).toBeUndefined();
    expect(stored.description).toBe("");
  });
});
