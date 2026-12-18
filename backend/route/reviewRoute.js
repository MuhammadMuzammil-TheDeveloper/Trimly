
import express from "express";
import {
  SubmitReview,
  UpdateReview,
  GetMyReviews,
  GetBarberReviewsForCustomer,
  
} from "../controller/reviewController.js";

import authenticate from "../middleware/Auth.js";
import { requiredRoles } from "../middleware/Access.js";
import {
  validateBody,
  validateQuery,
} from "../middleware/validateBody.js";

import { ROLES } from "../config/role.js";
import { createReviewSchema, updateReviewSchema } from "../validation/review/reviewValidation.js";
import { paginationQuerySchema } from "../validation/barber/queryValidation.js";

const router = express.Router();

router.use(authenticate);

// Customer submits a review
router.post(
  "/",
  requiredRoles(ROLES.CUSTOMER),
  validateBody(createReviewSchema),
  SubmitReview,
);

// Customer edits their review (24 hours)
router.patch(
  "/:reviewId",
  requiredRoles(ROLES.CUSTOMER),
  validateBody(updateReviewSchema),
  UpdateReview,
);

// Barber views their own reviews
router.get(
  "/barber",
  requiredRoles(ROLES.BARBER),
  validateQuery(paginationQuerySchema),
  GetMyReviews,
);

// Customer views reviews of a particular barber
router.get(
  "/barber/:barberProfileId",
  requiredRoles(ROLES.CUSTOMER),
  validateQuery(paginationQuerySchema),
  GetBarberReviewsForCustomer,
);

export default router;
