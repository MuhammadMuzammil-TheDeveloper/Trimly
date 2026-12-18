import mongoose from "mongoose";
import Branch from "../model/branchModel.js";
import BarberProfile from "../model/barberProfileModel.js";
import Service from "../model/serviceModel.js";
import Booking from "../model/bookingModel.js";
import ScheduleUpdateRequest from "../model/scheduleUpdateRequestModel.js";
import DiscountSuggestion from "../model/discountSuggestionModel.js";
import { isBranchApproved } from "../config/branchVisibility.js";

const validId = (id) => mongoose.Types.ObjectId.isValid(id);

// Finds the salon an owner request is about: an explicit branchId, or the salon
// of the barber / service / booking / schedule request / suggestion it names.
const resolveBranchId = async (req) => {
  const { params = {}, query = {}, body = {} } = req;
  const direct = params.branchId ?? query.branchId ?? body.branchId;
  if (direct) return direct;

  if (validId(params.barberProfileId)) {
    return (await BarberProfile.findById(params.barberProfileId).select("currentBranchId").lean())
      ?.currentBranchId;
  }
  if (validId(params.serviceId)) {
    return (await Service.findById(params.serviceId).select("branchId").lean())?.branchId;
  }
  if (validId(params.requestId)) {
    const request = await ScheduleUpdateRequest.findById(params.requestId).select("barberProfileId").lean();
    if (!request) return null;
    return (await BarberProfile.findById(request.barberProfileId).select("currentBranchId").lean())
      ?.currentBranchId;
  }
  if (validId(params.suggestionId)) {
    return (await DiscountSuggestion.findById(params.suggestionId).select("branchId").lean())?.branchId;
  }
  if (validId(body.bookingId)) {
    return (await Booking.findById(body.bookingId).select("branchId").lean())?.branchId;
  }
  return null;
};

// Operational owner routes only work for an APPROVED salon of this owner.
// Applications (unapproved salons) use their own routes instead.
//
// This adds the approval rule only. A missing, unknown or someone else's salon
// falls through, and the service answers it exactly as it always did.
const requireOperatingBranch = async (req, res, next) => {
  try {
    const branchId = await resolveBranchId(req);
    if (!branchId || !validId(branchId)) return next();

    const branch = await Branch.findOne({ _id: branchId, deletedAt: null })
      .select("ownerId approvalStatus")
      .lean();
    if (!branch || String(branch.ownerId) !== String(req.user.id)) return next();

    if (!isBranchApproved(branch)) {
      return res.status(403).json({
        success: false,
        error: {
          code: "BRANCH_NOT_APPROVED",
          message: "This salon is not approved yet. It can be used after admin approval.",
          approvalStatus: branch.approvalStatus || null,
        },
      });
    }
    return next();
  } catch (error) {
    return res.status(500).json({
      success: false,
      error: { code: "SERVER_ERROR", message: "Internal server error" },
    });
  }
};

export default requireOperatingBranch;
