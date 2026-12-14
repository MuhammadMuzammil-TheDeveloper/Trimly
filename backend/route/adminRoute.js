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

// Salon owner registration requests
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
