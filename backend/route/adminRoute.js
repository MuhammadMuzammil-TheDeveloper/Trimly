import express from "express";
import {
  AdminLogin,
  AdminLogout,
  GetAdminProfile,
  GetDashboardStats,
  GetSalonRequests,
  GetSalonRequestDetails,
  ApproveSalonRequest,
  RejectSalonRequest,
} from "../controller/adminController.js";
import {
  AdminListApplications,
  AdminGetApplication,
  AdminApproveApplication,
  AdminRejectApplication,
  AdminGetPhotoContent,
} from "../controller/salonApplicationController.js";
import {
  idParamSchema,
  photoParamSchema,
  adminListApplicationsQuerySchema,
  adminApproveSchema,
  adminRejectSchema,
} from "../validation/owner/salonApplicationValidation.js";
import authenticate from "../middleware/Auth.js";
import { requiredRoles } from "../middleware/Access.js";
import { validateBody, validateParams, validateQuery } from "../middleware/validateBody.js";
import { ROLES } from "../config/role.js";
import {
  adminLoginSchema,
  adminLogoutSchema,
  salonRequestIdParamSchema,
  listSalonRequestsQuerySchema,
  rejectSalonRequestSchema,
} from "../validation/admin/adminValidation.js";

const router = express.Router();

// ==========================================
// Public
// ==========================================
router.post("/login", validateBody(adminLoginSchema), AdminLogin);

// ==========================================
// Protected: valid JWT + ADMIN role read from the database
// ==========================================
router.use(authenticate);
router.use(requiredRoles(ROLES.ADMIN));

router.post("/logout", validateBody(adminLogoutSchema), AdminLogout);
router.get("/me", GetAdminProfile);

// Dashboard
router.get("/dashboard/stats", GetDashboardStats);

// Salon applications: one review per location
router.get("/salon-applications", validateQuery(adminListApplicationsQuerySchema), AdminListApplications);
router.get("/salon-applications/:id", validateParams(idParamSchema), AdminGetApplication);
router.get("/salon-applications/:id/photos/:assetId/content", validateParams(photoParamSchema), AdminGetPhotoContent);
router.patch("/salon-applications/:id/approve", validateParams(idParamSchema), validateBody(adminApproveSchema), AdminApproveApplication);
router.patch("/salon-applications/:id/reject", validateParams(idParamSchema), validateBody(adminRejectSchema), AdminRejectApplication);

// Legacy owner-level requests. These only set the owner flag; they can never
// publish a salon, because every location needs its own approval above.
router.get("/salon-requests", validateQuery(listSalonRequestsQuerySchema), GetSalonRequests);
router.get("/salon-requests/:id", validateParams(salonRequestIdParamSchema), GetSalonRequestDetails);
router.patch("/salon-requests/:id/approve", validateParams(salonRequestIdParamSchema), ApproveSalonRequest);
router.patch(
  "/salon-requests/:id/reject",
  validateParams(salonRequestIdParamSchema),
  validateBody(rejectSalonRequestSchema),
  RejectSalonRequest,
);

export default router;
