import * as service from "../services/owner/discountSuggestionService.js";

const ERRORS = {
  BRANCH_NOT_FOUND: [404, "No salon found for this branch"],
  UNAUTHORIZED: [403, "You do not own this salon"],
  BRANCH_NOT_APPROVED: [403, "This salon is not approved yet"],
  SUGGESTION_NOT_FOUND: [404, "Discount suggestion not found"],
  SUGGESTION_ALREADY_DECIDED: [409, "This suggestion was already accepted, ignored or expired"],
  SUGGESTION_EXPIRED: [409, "This suggestion is for a day that has already started"],
  INVALID_SERVICE: [400, "One or more services do not belong to this salon"],
  INVALID_TIME_WINDOW: [400, "The end time must be after the start time"],
  DISCOUNT_IN_PAST: [400, "A discount cannot be for a time that has already passed"],
  DISCOUNT_INVALID_DATE: [400, "The date is not a valid date"],
};

const fail = (res, error) => {
  const [status, message] = ERRORS[error.message] ?? [500, "Internal server error"];
  return res.status(status).json({
    success: false,
    error: { code: ERRORS[error.message] ? error.message : "SERVER_ERROR", message },
  });
};

export const GetDiscountSuggestions = async (req, res) => {
  try {
    const { branchId, days } = res.locals.validatedQuery;
    const data = await service.getDiscountSuggestions(req.user.id, branchId, days);
    return res.status(200).json({ success: true, message: "Discount suggestions fetched successfully", data });
  } catch (error) {
    return fail(res, error);
  }
};

export const AcceptDiscountSuggestion = async (req, res) => {
  try {
    const data = await service.acceptDiscountSuggestion(req.user.id, req.params.suggestionId, req.body);
    return res.status(200).json({ success: true, message: "Discount applied to the services", data });
  } catch (error) {
    return fail(res, error);
  }
};

export const IgnoreDiscountSuggestion = async (req, res) => {
  try {
    const data = await service.ignoreDiscountSuggestion(req.user.id, req.params.suggestionId, req.body);
    return res.status(200).json({ success: true, message: "Discount suggestion ignored", data });
  } catch (error) {
    return fail(res, error);
  }
};
