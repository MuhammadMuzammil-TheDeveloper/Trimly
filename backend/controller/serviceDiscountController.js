import * as service from "../services/owner/serviceDiscountService.js";

const ERRORS = {
  BRANCH_NOT_FOUND: [404, "No salon found for this branch"],
  UNAUTHORIZED: [403, "You do not own this salon"],
  BRANCH_NOT_APPROVED: [403, "This salon is not approved yet"],
  INVALID_SERVICE: [400, "One or more services do not belong to this salon"],
  DISCOUNT_INVALID_DATE: [400, "The date is not a valid date"],
  INVALID_TIME_WINDOW: [400, "The end time must be after the start time"],
  DISCOUNT_IN_PAST: [400, "A discount cannot be for a time that has already passed"],
  DISCOUNT_NOT_FOUND: [404, "Discount not found"],
  DISCOUNT_ALREADY_CANCELLED: [409, "This discount was already cancelled"],
  DISCOUNT_EXPIRED: [409, "This discount has already ended"],
};

const fail = (res, error) => {
  const known = ERRORS[error.message];
  if (!known) console.error("Service discount error:", error);
  return res.status(known ? known[0] : 500).json({
    success: false,
    error: {
      code: known ? error.message : "SERVER_ERROR",
      message: known ? (error.humanMessage ?? known[1]) : "Internal server error",
    },
  });
};

export const CreateServiceDiscount = async (req, res) => {
  try {
    const data = await service.createManualDiscount(req.user.id, req.body);
    return res.status(201).json({ success: true, message: "Discount created", data });
  } catch (error) {
    return fail(res, error);
  }
};

export const ListServiceDiscounts = async (req, res) => {
  try {
    const { branchId, ...query } = res.locals.validatedQuery;
    const data = await service.listServiceDiscounts(req.user.id, branchId, query);
    return res.status(200).json({ success: true, message: "Discounts fetched successfully", data });
  } catch (error) {
    return fail(res, error);
  }
};

export const CancelServiceDiscount = async (req, res) => {
  try {
    const data = await service.cancelServiceDiscount(
      req.user.id,
      req.params.discountId,
      req.body.branchId,
    );
    return res.status(200).json({ success: true, message: "Discount cancelled", data });
  } catch (error) {
    return fail(res, error);
  }
};
