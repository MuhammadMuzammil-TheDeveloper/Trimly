import Booking from "../model/bookingModel.js";
import Status from "../model/statusModel.js";
import User from "../model/userModel.js";

// Timezone used to group bookings by calendar day / hour.
const STATS_TIMEZONE = "Asia/Karachi";

// One aggregation that returns everything the statistics screens need.
// `filter` is { barberId } or { branchId }; `completedStatusId` marks revenue bookings.
export const aggregateBookingStatistics = async ({
  filter,
  from,
  to,
  completedTo = to,
  completedStatusId,
}) => {
  const match = {
    ...filter,
    deletedAt: null,
    bookingDate: { $gte: from, $lte: to },
  };

  const completedMatch = completedStatusId
    ? { $match: { statusId: completedStatusId, bookingDate: { $lte: completedTo } } }
    : { $match: { _id: null } };

  const [result] = await Booking.aggregate([
    { $match: match },
    {
      $facet: {
        byStatus: [{ $group: { _id: "$statusId", count: { $sum: 1 } } }],
        totals: [
          completedMatch,
          {
            $group: {
              _id: null,
              revenue: { $sum: "$totalAmount" },
              appointments: { $sum: 1 },
              customers: { $addToSet: "$customerId" },
            },
          },
        ],
        daily: [
          completedMatch,
          {
            $group: {
              _id: {
                $dateToString: {
                  format: "%Y-%m-%d",
                  date: "$bookingDate",
                  timezone: STATS_TIMEZONE,
                },
              },
              revenue: { $sum: "$totalAmount" },
              appointments: { $sum: 1 },
            },
          },
        ],
        hours: [
          completedMatch,
          {
            $group: {
              _id: { $substr: ["$startTime", 0, 2] },
              appointments: { $sum: 1 },
            },
          },
          { $sort: { appointments: -1 } },
          { $limit: 3 },
        ],
        topServices: [
          completedMatch,
          { $unwind: "$services" },
          {
            $group: {
              _id: "$services.name",
              appointments: { $sum: 1 },
              revenue: { $sum: "$services.price" },
            },
          },
          { $sort: { appointments: -1, revenue: -1 } },
          { $limit: 5 },
        ],
        byBarber: [
          completedMatch,
          {
            $group: {
              _id: "$barberId",
              appointments: { $sum: 1 },
              revenue: { $sum: "$totalAmount" },
            },
          },
          { $sort: { revenue: -1 } },
          { $limit: 5 },
        ],
      },
    },
  ]);

  return result;
};

// Names for the barbers that appear in a statistics result.
export const findUserNamesByIds = async (userIds) => {
  if (!userIds || userIds.length === 0) return [];
  return await User.find({ _id: { $in: userIds } })
    .select("name")
    .lean();
};

// Booking statuses with their names (the shared status lookup returns ids only).
export const findBookingStatuses = async (names) => {
  return await Status.find({ name: { $in: names }, type: "BOOKING", deletedAt: null })
    .select("name")
    .lean();
};
