import * as ownerService from "../services/owner/salonApplicationService.js";
import * as adminService from "../services/admin/salonApplicationReviewService.js";
import { sendApplicationError, ApplicationError } from "../utils/applicationError.js";
import * as applicationRepository from "../repository/salonApplicationRepository.js";
import { EDITABLE_BRANCH_STATUSES } from "../config/salonApproval.js";
import {
  photoUploadFieldsSchema,
  legacyRegisterSalonSchema,
} from "../validation/owner/salonApplicationValidation.js";

const ok = (res, status, message, data) =>
  res.status(status).json({ success: true, message, data });

// A retried "create" must give back the same application. The key can come as
// a header or as `clientRequestKey` in the body.
const keyFrom = (req) =>
  req.get("Idempotency-Key")?.trim() || req.body?.clientRequestKey || undefined;

// ---------------------------------------------------------------------------
// Owner
// ---------------------------------------------------------------------------

export const StartApplication = async (req, res) => {
  try {
    const { clientRequestKey: _ignored, ...fields } = req.body;
    const { application, created } = await ownerService.startApplication(req.user.id, {
      ...fields,
      clientRequestKey: keyFrom(req),
    });
    return ok(
      res,
      created ? 201 : 200,
      created ? "Salon application started." : "Salon application already exists.",
      application,
    );
  } catch (error) {
    return sendApplicationError(res, error, "start application");
  }
};

export const ListApplications = async (req, res) => {
  try {
    return ok(res, 200, "Salon applications fetched successfully", await ownerService.listApplications(req.user.id));
  } catch (error) {
    return sendApplicationError(res, error, "list applications");
  }
};

export const GetApplication = async (req, res) => {
  try {
    return ok(res, 200, "Salon application fetched successfully", await ownerService.getApplication(req.user.id, req.params.id));
  } catch (error) {
    return sendApplicationError(res, error, "get application");
  }
};

export const UpdateApplication = async (req, res) => {
  try {
    return ok(res, 200, "Salon application saved.", await ownerService.updateApplication(req.user.id, req.params.id, req.body));
  } catch (error) {
    return sendApplicationError(res, error, "update application");
  }
};

// Runs BEFORE the upload is read: only the owner of an editable application
// may send a file, so nobody else can make the server buffer one.
export const preflightPhotoUpload = async (req, res, next) => {
  try {
    const application = await applicationRepository.findOwned(req.params.id, req.user.id);
    if (!application || !application.approvalStatus) {
      throw new ApplicationError(404, "APPLICATION_NOT_FOUND", "Salon application not found");
    }
    if (!EDITABLE_BRANCH_STATUSES.includes(application.approvalStatus)) {
      throw new ApplicationError(409, "APPLICATION_LOCKED", "This application cannot be changed now");
    }
    return next();
  } catch (error) {
    return sendApplicationError(res, error, "photo preflight");
  }
};

export const UploadApplicationPhoto = async (req, res) => {
  try {
    const { error, value } = photoUploadFieldsSchema.validate(req.body, { abortEarly: false });
    if (error) {
      throw new ApplicationError(
        400,
        "VALIDATION_ERROR",
        error.details.map((d) => d.message).join(", "),
      );
    }
    const data = await ownerService.uploadPhoto(req.user.id, req.params.id, {
      file: req.file,
      purpose: value.purpose,
      revision: value.revision,
    });
    return ok(res, 201, "Photo saved.", data);
  } catch (error) {
    return sendApplicationError(res, error, "upload photo");
  }
};

export const RemoveApplicationPhoto = async (req, res) => {
  try {
    const data = await ownerService.removePhoto(
      req.user.id,
      req.params.id,
      req.params.assetId,
      req.body.revision,
    );
    return ok(res, 200, "Photo removed.", data);
  } catch (error) {
    return sendApplicationError(res, error, "remove photo");
  }
};

export const SubmitApplication = async (req, res) => {
  try {
    const data = await ownerService.submitApplication(req.user.id, req.params.id, req.body.revision);
    return ok(res, 200, "Salon application submitted for review.", data);
  } catch (error) {
    return sendApplicationError(res, error, "submit application");
  }
};

const sendImage = (res, { buffer, contentType }) => {
  res.set({
    "Content-Type": contentType,
    "Content-Length": buffer.length,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  return res.status(200).send(buffer);
};

export const GetOwnPhotoContent = async (req, res) => {
  try {
    return sendImage(res, await ownerService.readOwnPhoto(req.user.id, req.params.id, req.params.assetId));
  } catch (error) {
    return sendApplicationError(res, error, "read photo");
  }
};

// POST /api/owner/salon (kept): same review path, see the service comment.
export const RegisterSalon = async (req, res) => {
  try {
    const { error } = legacyRegisterSalonSchema.validate(req.body, { abortEarly: false });
    if (error) {
      throw new ApplicationError(400, "VALIDATION_ERROR", error.details.map((d) => d.message).join(", "));
    }
    const { submitted, branch } = await ownerService.registerSalonLegacy(req.user.id, req.body);
    return res.status(201).json({
      success: true,
      message: "Salon application submitted for review. Pending Admin approval.",
      data: {
        _id: branch._id,
        name: branch.name,
        address: branch.address,
        area: branch.area,
        city: branch.city,
        approvalStatus: branch.approvalStatus,
        revision: submitted.revision,
        policy: branch.policy,
        message: "Salon registered successfully. Pending Admin approval.",
      },
    });
  } catch (error) {
    return sendApplicationError(res, error, "register salon");
  }
};

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export const AdminListApplications = async (req, res) => {
  try {
    return ok(res, 200, "Salon applications fetched successfully", await adminService.listApplications(res.locals.validatedQuery));
  } catch (error) {
    return sendApplicationError(res, error, "admin list applications");
  }
};

export const AdminGetApplication = async (req, res) => {
  try {
    return ok(res, 200, "Salon application fetched successfully", await adminService.getApplicationDetail(req.params.id));
  } catch (error) {
    return sendApplicationError(res, error, "admin get application");
  }
};

export const AdminApproveApplication = async (req, res) => {
  try {
    const data = await adminService.approveApplication(req.user.id, req.params.id, req.body.revision);
    return ok(res, 200, "Salon approved.", data);
  } catch (error) {
    return sendApplicationError(res, error, "approve application");
  }
};

export const AdminRejectApplication = async (req, res) => {
  try {
    const data = await adminService.rejectApplication(
      req.user.id,
      req.params.id,
      req.body.revision,
      req.body.rejectionReason,
    );
    return ok(res, 200, "Salon application rejected.", data);
  } catch (error) {
    return sendApplicationError(res, error, "reject application");
  }
};

export const AdminGetPhotoContent = async (req, res) => {
  try {
    return sendImage(res, await adminService.readApplicationPhoto(req.params.id, req.params.assetId));
  } catch (error) {
    return sendApplicationError(res, error, "admin read photo");
  }
};
