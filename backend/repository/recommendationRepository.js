import Booking from "../model/bookingModel.js";
import Branch from "../model/branchModel.js";
import { approvedBranchFilter } from "../config/branchVisibility.js";
import BarberProfile from "../model/barberProfileModel.js";
import Review from "../model/reviewModel.js";
import Service from "../model/serviceModel.js";
import Status from "../model/statusModel.js";
import { SENTIMENTS } from "../config/sentiment.js";

// ---------- Booking history / popularity ----------

export const findBookingStatusIds = async (names) => {
  const statuses = await Status.find({
    type: "BOOKING",
    name: { $in: names },
    deletedAt: null,
  })
    .select("_id")
    .lean();

  return statuses.map((s) => s._id);
};

export const findCustomerBookings = async (customerId, statusIds) => {
  if (!statusIds.length) return [];

  return Booking.find({
    customerId,
    statusId: { $in: statusIds },
    deletedAt: null,
  })
    .select("barberId branchId services")
    .lean();
};

// Platform-wide demand per branch / barber (barberId is a User id).
export const aggregateBookingCounts = async (groupField, statusIds) => {
  if (!statusIds.length) return [];

  return Booking.aggregate([
    { $match: { statusId: { $in: statusIds }, deletedAt: null } },
    { $group: { _id: `$${groupField}`, count: { $sum: 1 } } },
  ]);
};

export const aggregateServiceBookingCounts = async (statusIds) => {
  if (!statusIds.length) return [];

  return Booking.aggregate([
    { $match: { statusId: { $in: statusIds }, deletedAt: null } },
    { $unwind: "$services" },
    { $match: { "services.serviceId": { $ne: null } } },
    { $group: { _id: "$services.serviceId", count: { $sum: 1 } } },
  ]);
};

// ---------- Reviews ----------

export const findCustomerReviews = async (customerId) => {
  return Review.find({ customerId, deletedAt: null })
    .select("branchId barberId rating")
    .lean();
};

// groupField: "branchId" or "barberId" (barberId is a User id).
export const aggregateReviewStats = async (groupField) => {
  return Review.aggregate([
    { $match: { deletedAt: null } },
    {
      $group: {
        _id: `$${groupField}`,
        count: { $sum: 1 },
        avgRating: { $avg: "$rating" },
        positive: {
          $sum: { $cond: [{ $eq: ["$aiSentiment", SENTIMENTS.POSITIVE] }, 1, 0] },
        },
        neutral: {
          $sum: { $cond: [{ $eq: ["$aiSentiment", SENTIMENTS.NEUTRAL] }, 1, 0] },
        },
        negative: {
          $sum: { $cond: [{ $eq: ["$aiSentiment", SENTIMENTS.NEGATIVE] }, 1, 0] },
        },
      },
    },
  ]);
};

// ---------- Candidates ----------

export const findCandidateBranches = async () => {
  return Branch.find({
    $and: [
      { deletedAt: null, isOpen: { $ne: false } },
      approvedBranchFilter(),
    ],
  })
    .select("name address area city location avgRating ratingCount")
    .lean();
};

export const findCandidateBarberProfiles = async (branchIds) => {
  if (!branchIds.length) return [];

  return BarberProfile.find({
    currentBranchId: { $in: branchIds },
    deletedAt: null,
  })
    .select(
      "userId currentBranchId bio specialties isAvailable unavailableFrom unavailableTo avgRating ratingCount",
    )
    .populate("userId", "name profilePhoto roles deletedAt")
    .lean();
};

export const findCandidateServices = async ({ branchIds, categoryId }) => {
  if (!branchIds.length) return [];

  const query = {
    branchId: { $in: branchIds },
    deletedAt: null,
    isActive: true,
  };
  if (categoryId) query.categoryId = categoryId;

  return Service.find(query)
    .select(
      "branchId categoryId name description price discountPercentage durationMinutes",
    )
    .populate("categoryId", "name")
    .lean();
};

// Categories of the services a customer has booked before.
export const findServicesByIds = async (serviceIds) => {
  if (!serviceIds.length) return [];

  return Service.find({ _id: { $in: serviceIds } })
    .select("categoryId name")
    .populate("categoryId", "name")
    .lean();
};
