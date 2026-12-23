import DiscountSuggestion from "../model/discountSuggestionModel.js";
import Booking from "../model/bookingModel.js";
import Service from "../model/serviceModel.js";

export const findSuggestionsByBranchAndDates = async (branchId, dates) =>
  DiscountSuggestion.find({ branchId, date: { $in: dates } }).lean();

export const findSuggestionById = async (suggestionId, branchId) =>
  DiscountSuggestion.findOne({ _id: suggestionId, branchId }).lean();

export const createSuggestion = async (data) =>
  (await DiscountSuggestion.create(data)).toObject();

export const updateSuggestion = async (suggestionId, data, onlyIfStatus = null) =>
  DiscountSuggestion.findOneAndUpdate(
    { _id: suggestionId, ...(onlyIfStatus && { status: onlyIfStatus }) },
    { $set: data },
    { returnDocument: "after" },
  ).lean();

// Booked time of a whole salon, grouped per date (minutes come from start/end).
export const findBranchBookings = async (branchId, from, before, statusIds) =>
  Booking.find({
    branchId,
    statusId: { $in: statusIds },
    bookingDate: { $gte: from, $lt: before },
    deletedAt: null,
  })
    .select("bookingDate startTime endTime")
    .lean();

export const findActiveServicesWithDiscount = async (branchId) =>
  Service.find({ branchId, isActive: true, deletedAt: null })
    .select("name price discountPercentage")
    .sort({ name: 1 })
    .lean();
