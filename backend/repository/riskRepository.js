import mongoose from "mongoose";
import Booking from "../model/bookingModel.js";
import User from "../model/userModel.js";

const toObjectIds = (ids) =>
  [...new Set(ids.map(String))]
    .filter((id) => mongoose.isValidObjectId(id))
    .map((id) => new mongoose.Types.ObjectId(id));

// One row per customer: how many bookings ended in each way since `from`.
export const aggregateCustomerOutcomes = async (
  customerIds,
  { completedId, noShowId, cancelledId },
  from,
  recentFrom,
) =>
  Booking.aggregate([
    {
      $match: {
        customerId: { $in: toObjectIds(customerIds) },
        bookingDate: { $gte: from },
        deletedAt: null,
      },
    },
    {
      $group: {
        _id: "$customerId",
        completed: { $sum: { $cond: [{ $eq: ["$statusId", completedId] }, 1, 0] } },
        noShows: { $sum: { $cond: [{ $eq: ["$statusId", noShowId] }, 1, 0] } },
        recentNoShows: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ["$statusId", noShowId] },
                  { $gte: ["$bookingDate", recentFrom] },
                ],
              },
              1,
              0,
            ],
          },
        },
        lateCancels: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ["$statusId", cancelledId] },
                  {
                    $regexMatch: {
                      input: { $ifNull: ["$cancelReason", ""] },
                      regex: "^LATE_CANCEL",
                    },
                  },
                ],
              },
              1,
              0,
            ],
          },
        },
      },
    },
  ]);

export const findLoyaltyPointsByUserIds = async (userIds) =>
  User.find({ _id: { $in: toObjectIds(userIds) } })
    .select("loyaltyPoints")
    .lean();
