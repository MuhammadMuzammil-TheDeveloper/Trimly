import Booking from "../model/bookingModel.js";
import Status from "../model/statusModel.js";
import Payment from "../model/paymentModel.js";

// Terminal statuses — booking slot no longer blocked
const TERMINAL_BOOKING_STATUSES = [
  "COMPLETED",
  "CANCELLED",
  "REJECTED",
  "EXPIRED",
  "NO_SHOW",
];

export const startBooking = async (
  bookingId,
  barberUserId,
  confirmedStatusId,
  inProgressStatusId,
) => {
  return Booking.findOneAndUpdate(
    {
      _id: bookingId,
      barberId: barberUserId,
      statusId: confirmedStatusId,
      deletedAt: null,
    },
    {
      $set: {
        statusId: inProgressStatusId,
        actualStartTime: new Date(),
        customerPresent: true,
        isActive: true,
      },
    },
    {
      new: true,
      runValidators: true,
    },
  )
    .populate("statusId", "name type")
    .lean();
};
// Find initial booking status
export const findBookingStatus = async (name, type) => {
  return Status.findOne({
    name,
    type,
    deletedAt: null,
  }).lean();
};

// Create booking
export const createBookingRecord = async (data, session = null) => {
  if (session) {
    const [booking] = await Booking.create([data], { session });
    return booking;
  }

  return Booking.create(data);
};

// Find overlapping bookings
export const findOverlappingBookings = async ({
  barberUserId,
  dateStart,
  dateEnd,
  startTime,
  endTime,
}) => {
  const own = await Booking.find({
    barberId: barberUserId,
    bookingDate: {
      $gte: dateStart,
      $lt: dateEnd,
    },
    startTime: { $lt: endTime },
    endTime: { $gt: startTime },
    deletedAt: null,
  })
    .populate("statusId", "name type")
    .lean();

  // A time proposed by a barber is held for the customer until they answer.
  const holds = await findRescheduleHoldsOnDate({
    barberUserId,
    dateStart,
    dateEnd,
  });
  const heldHere = holds.filter(
    (h) => h.startTime < endTime && h.endTime > startTime,
  );

  return [...own, ...heldHere];
};

// Pending reschedules whose proposed time falls in the range, shaped like the
// booking they would become (proposed date and times in place of the current).
export const findRescheduleHoldsOnDate = async ({
  barberUserId,
  dateStart,
  dateEnd,
}) => {
  const pending = await Booking.find({
    barberId: barberUserId,
    rescheduleProposedDate: { $gte: dateStart, $lt: dateEnd },
    deletedAt: null,
  })
    .populate("statusId", "name type")
    .lean();

  return pending.map((b) => ({
    ...b,
    bookingDate: b.rescheduleProposedDate,
    startTime: b.rescheduleProposedStartTime,
    endTime: b.rescheduleProposedEndTime,
  }));
};

// A customer's own booking, with its status, for answering a reschedule.
export const findBookingForCustomerAction = async (bookingId, customerId) => {
  return Booking.findOne({
    _id: bookingId,
    customerId,
    deletedAt: null,
  }).populate("statusId", "name type");
};

// Reschedule proposals whose answer time has run out.
export const findDueReschedules = async (now = new Date()) => {
  const pending = await Status.findOne({
    type: "BOOKING",
    name: "PENDING_CUSTOMER_RESCHEDULE",
  })
    .select("_id")
    .lean();
  if (!pending) return [];

  return Booking.find({
    statusId: pending._id,
    holdExpiresAt: { $lt: now },
    deletedAt: null,
  }).populate("statusId", "name type");
};

// Fetch booking request details for the logged-in barber
export const findBookingRequestDetailsByBarber = async (
  bookingId,
  barberUserId,
) => {
  return Booking.findOne({
    _id: bookingId,
    barberId: barberUserId,
    deletedAt: null,
  })
    .populate("customerId", "name profilePhoto phone")
    .populate("branchId", "name address")
    .populate("statusId", "name type")
    .lean();
};

export const findBookingStatuses = async () => {
  return Status.find({
    type: "BOOKING",
    deletedAt: null,
  }).lean();
};

export const findBookingsByCustomer = async (
  customerId,
  { page = 1, limit = 10 } = {},
) => {
  const skip = (page - 1) * limit;

  const filter = {
    customerId,
    deletedAt: null,
  };

  const [bookings, total] = await Promise.all([
    Booking.find(filter)
      .populate("branchId", "name address")
      .populate("barberId", "name profilePhoto")
      .populate("statusId", "name type")
      .sort({ bookingDate: -1, startTime: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),

    Booking.countDocuments(filter),
  ]);

  return {
    bookings,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
};

export const findBookingByIdAndCustomer = async (bookingId, customerId) => {
  return Booking.findOne({
    _id: bookingId,
    customerId,
    deletedAt: null,
  })
    .populate("branchId", "name address")
    .populate("barberId", "name profilePhoto")
    .populate("statusId", "name type")
    .populate("services.serviceId", "name price durationMinutes")
    .lean();
};

export const findUpcomingBookingsByCustomer = async (
  customerId,
  todayDateStr,
  currentTimeStr,
  { page = 1, limit = 10 } = {},
) => {
  const today = new Date(`${todayDateStr}T00:00:00.000Z`);

  const filter = {
    customerId,
    deletedAt: null,
    $or: [
      { bookingDate: { $gt: today } },
      {
        bookingDate: today,
        startTime: { $gte: currentTimeStr },
      },
    ],
  };

  const [bookings, total] = await Promise.all([
    Booking.find(filter)
      .populate("branchId", "name address")
      .populate("barberId", "name profilePhoto")
      .populate("statusId", "name type")
      .sort({ bookingDate: 1, startTime: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),

    Booking.countDocuments(filter),
  ]);

  return {
    bookings,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
};

export const findPastBookingsByCustomer = async (
  customerId,
  today,
  currentTime,
  { page = 1, limit = 10 } = {},
) => {
  const filter = {
    customerId,
    deletedAt: null,
    $or: [
      { bookingDate: { $lt: today } },
      {
        bookingDate: today,
        endTime: { $lte: currentTime },
      },
    ],
  };

  const [bookings, total] = await Promise.all([
    Booking.find(filter)
      .populate("branchId", "name address")
      .populate("barberId", "name profilePhoto")
      .populate("statusId", "name type")
      .sort({ bookingDate: -1, startTime: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),

    Booking.countDocuments(filter),
  ]);

  return {
    bookings,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
};

// Booking status, including hold expiration for frontend countdowns
export const findBookingStatusById = async (bookingId, customerId) => {
  return Booking.findOne({
    _id: bookingId,
    customerId,
    deletedAt: null,
  })
    .select(
      "appointmentCode statusId bookingDate startTime endTime holdExpiresAt",
    )
    .populate("statusId", "name type description")
    .lean();
};

export const findBookingAppointmentCode = async (bookingId, customerId) => {
  return Booking.findOne({
    _id: bookingId,
    customerId,
    deletedAt: null,
  })
    .select("appointmentCode bookingDate startTime endTime statusId")
    .populate("statusId", "name type")
    .lean();
};

export const findBookingForCancellation = async (bookingId, customerId) => {
  return Booking.findOne({
    _id: bookingId,
    customerId,
    deletedAt: null,
  })
    .populate("statusId", "name type")
    .lean();
};

export const updateBookingCancellation = async (
  bookingId,
  customerId,
  expectedStatusId,
  cancelledStatusId,
  reason,
) => {
  return Booking.findOneAndUpdate(
    {
      _id: bookingId,
      customerId,
      statusId: expectedStatusId,
      deletedAt: null,
    },
    {
      $set: {
        statusId: cancelledStatusId,
        cancelReason: reason,
        isActive: false,
      },
    },
    { new: true, runValidators: true },
  )
    .populate("statusId", "name type")
    .lean();
};

export const findBookingForReschedule = async (bookingId, customerId) => {
  return Booking.findOne({
    _id: bookingId,
    customerId,
    deletedAt: null,
  })
    .populate("statusId", "name type")
    .lean();
};

export const updateBookingReschedule = async (
  bookingId,
  customerId,
  expectedStatusId,
  data,
) => {
  return Booking.findOneAndUpdate(
    {
      _id: bookingId,
      customerId,
      statusId: expectedStatusId,
      deletedAt: null,
    },
    {
      $set: {
        bookingDate: data.bookingDate,
        startTime: data.startTime,
        endTime: data.endTime,
      },
    },
    {
      new: true,
      runValidators: true,
    },
  )
    .populate("statusId", "name type")
    .lean();
};

export const findBookingCancellationDetails = async (bookingId, customerId) => {
  return Booking.findOne({
    _id: bookingId,
    customerId,
    deletedAt: null,
  })
    .select(
      "appointmentCode bookingDate startTime endTime " +
        "statusId cancelReason totalAmount depositAmount " +
        "subtotalAmount originalSubtotalAmount serviceDiscountAmount " +
        "loyaltyDiscountAmount loyaltyPointsRedeemed " +
        "branchId barberId updatedAt",
    )
    .populate("statusId", "name type description")
    .populate("branchId", "name address")
    .populate("barberId", "name profilePhoto")
    .lean();
};

export const findBookingForRefundStatus = async (bookingId, customerId) => {
  return Booking.findOne({
    _id: bookingId,
    customerId,
    deletedAt: null,
  })
    .select("appointmentCode statusId totalAmount depositAmount")
    .populate("statusId", "name type")
    .lean();
};

// Find refund records stored in Payment collection
export const findRefundPaymentsByBooking = async (bookingId) => {
  return Payment.find({
    bookingId,
    deletedAt: null,
  })
    .populate("statusId", "name type")
    .sort({ createdAt: -1 })
    .lean();
};

export const findCurrentBooking = async (barberUserId, currentDateTime) => {
  const statuses = await Status.find({
    name: { $in: ["CONFIRMED", "IN_PROGRESS"] },
    type: "BOOKING",
    deletedAt: null,
  })
    .select("_id")
    .lean();

  const statusIds = statuses.map((s) => s._id);

  // Booking dates are stored as UTC midnight of the Asia/Karachi calendar day,
  // so "today" and "now" must be read in Karachi time, not the server's clock.
  const karachiDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(currentDateTime);
  const today = new Date(`${karachiDate}T00:00:00.000Z`);
  const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);

  const currentTime = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Karachi",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(currentDateTime);

  return Booking.findOne({
    barberId: barberUserId,
    bookingDate: { $gte: today, $lt: tomorrow },
    statusId: { $in: statusIds },
    startTime: { $lte: currentTime },
    endTime: { $gt: currentTime },
    deletedAt: null,
  }).lean();
};

// Find bookings for a barber on a specific date.
// Populate status so availability can distinguish active and inactive bookings.
export const findBookingsForDate = async (barberUserId, dateStart, dateEnd) => {
  return Booking.find({
    barberId: barberUserId,
    bookingDate: {
      $gte: dateStart,
      $lt: dateEnd,
    },
    deletedAt: null,
  })
    .select("startTime endTime statusId holdExpiresAt services")
    .populate("statusId", "name type")
    .lean();
};

// Create pending booking with optional MongoDB session
export const createPendingBooking = async (bookingData, session = null) => {
  if (session) {
    const [booking] = await Booking.create([bookingData], { session });
    return booking;
  }

  return Booking.create(bookingData);
};

// Fetch booking details for Socket.IO notification
export const findBookingNotificationById = async (bookingId) => {
  return Booking.findById(bookingId)
    .select(
      "appointmentCode customerId barberId branchId services bookingDate startTime endTime totalAmount holdExpiresAt statusId",
    )
    .populate("customerId", "name profilePhoto")
    .populate("branchId", "name")
    .populate("statusId", "name")
    .lean();
};

// Requests this barber has not answered and that are still inside their hold.
export const findPendingRequestsForBarber = async (barberUserId, now) => {
  const pending = await Status.findOne({ type: "BOOKING", name: "PENDING_BARBER" }).select("_id");
  if (!pending) return [];
  return Booking.find({
    barberId: barberUserId,
    statusId: pending._id,
    holdExpiresAt: { $gt: now },
    deletedAt: null,
  })
    .populate("customerId", "name profilePhoto")
    .populate("branchId", "name")
    .sort({ holdExpiresAt: 1 })
    .limit(20)
    .lean();
};

export const findActiveBookingsForDay = async (barberUserId, dateString) => {
  const dateStart = new Date(`${dateString}T00:00:00.000Z`);
  const dateEnd = new Date(dateStart.getTime() + 24 * 60 * 60 * 1000);

  // Status list jinki humein timeline mein dikhani hai (rejected/cancelled nahi)
  const activeStatuses = await Status.find({
    type: "BOOKING",
    name: {
      $in: [
        "CONFIRMED",
        "IN_PROGRESS",
        "COMPLETED",
        "PENDING_BARBER",
        "PENDING_CUSTOMER",
        "PENDING_BARBER_APPROVAL",
        "PENDING_CUSTOMER_RESCHEDULE",
      ],
    },
  }).select("_id");

  return Booking.find({
    barberId: barberUserId,
    bookingDate: { $gte: dateStart, $lt: dateEnd },
    statusId: { $in: activeStatuses.map((s) => s._id) },
    deletedAt: null,
  })
    .populate("customerId", "name profilePhoto")
    .populate("statusId", "name")
    .sort({ startTime: 1 })
    .lean();
};

export const findOtherBookingInStatus = async (
  barberUserId,
  statusId,
  excludeBookingId,
) => {
  return Booking.findOne({
    _id: { $ne: excludeBookingId },
    barberId: barberUserId,
    statusId,
    deletedAt: null,
  })
    .select("_id")
    .lean();
};

export const findBookingByIdAndBarber = async (bookingId, barberUserId) => {
  return Booking.findOne({
    _id: bookingId,
    barberId: barberUserId,
    deletedAt: null,
  }).populate("statusId", "name type");
};

// Marks a visit complete only if it is still in the expected status.
export const completeBookingIfInStatus = async (
  bookingId,
  fromStatusId,
  completedStatusId,
  completedAt,
  extra = {},
) => {
  return Booking.findOneAndUpdate(
    { _id: bookingId, statusId: fromStatusId, deletedAt: null },
    {
      $set: {
        statusId: completedStatusId,
        actualEndTime: completedAt,
        isActive: false,
        ...extra,
      },
    },
    { returnDocument: "after" },
  );
};

// FIX: Auto-set isActive based on status name (terminal → false)
export const updateBookingStatus = async (bookingId, newStatusId) => {
  const statusDoc = await Status.findById(newStatusId).select("name").lean();
  const isActive = !TERMINAL_BOOKING_STATUSES.includes(statusDoc?.name);

  return Booking.findByIdAndUpdate(
    bookingId,
    { $set: { statusId: newStatusId, isActive } },
    { returnDocument: "after" },
  );
};

export const findUpcomingBookingsByBarber = async (
  barberUserId,
  todayDateStr,
  currentTimeStr,
  statusIds,
  { page = 1, limit = 10 } = {},
) => {
  const today = new Date(`${todayDateStr}T00:00:00.000Z`);

  const inProgressStatus = await Status.findOne({
    name: "IN_PROGRESS",
    type: "BOOKING",
    deletedAt: null,
  })
    .select("_id")
    .lean();

  const filter = {
    barberId: barberUserId,
    deletedAt: null,
    $or: [
      // Confirmed visits stay listed after their start time (the app shows them as
      // overdue) until they are started, marked no-show or closed by the server.
      { statusId: { $in: statusIds } },
      ...(inProgressStatus ? [{ statusId: inProgressStatus._id }] : []),
    ],
  };

  const [bookings, total] = await Promise.all([
    Booking.find(filter)
      .populate("customerId", "name profilePhoto phone")
      .populate("branchId", "name address")
      .populate("statusId", "name")
      .sort({ bookingDate: 1, startTime: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),

    Booking.countDocuments(filter),
  ]);

  return {
    bookings,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
};

export const findCompletedBookingsByBarber = async (
  barberUserId,
  { page = 1, limit = 10 } = {},
) => {
  const completedStatus = await Status.findOne({
    name: "COMPLETED",
    type: "BOOKING",
    deletedAt: null,
  }).lean();

  if (!completedStatus) {
    return {
      bookings: [],
      total: 0,
      page,
      limit,
      totalPages: 0,
    };
  }

  const filter = {
    barberId: barberUserId,
    statusId: completedStatus._id,
    deletedAt: null,
  };

  const [bookings, total] = await Promise.all([
    Booking.find(filter)
      .populate("customerId", "name profilePhoto")
      .populate("statusId", "name type")
      .populate("branchId", "name address")
      .sort({ bookingDate: -1, startTime: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),

    Booking.countDocuments(filter),
  ]);

  return {
    bookings,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
};

export const findTodayBookingsByBarber = async (barberUserId, todayDate) => {
  const dateStart = new Date(`${todayDate}T00:00:00.000Z`);
  const dateEnd = new Date(dateStart.getTime() + 24 * 60 * 60 * 1000);

  // Active statuses list
  const activeStatuses = await Status.find({
    type: "BOOKING",
    name: {
      $in: [
        "PENDING_BARBER",
        "PENDING_CUSTOMER",
        "PENDING_CUSTOMER_RESCHEDULE",
        "PENDING_BARBER_APPROVAL",
        "CONFIRMED",
        "IN_PROGRESS",
        "COMPLETED",
      ],
    },
  }).select("_id");

  return Booking.find({
    barberId: barberUserId,
    bookingDate: { $gte: dateStart, $lt: dateEnd },
    statusId: { $in: activeStatuses.map((s) => s._id) },
    deletedAt: null,
  })
    .populate("customerId", "name profilePhoto phone")
    .populate("statusId", "name")
    .sort({ startTime: 1 })
    .lean();
};

export const findCompletedBookingById = async (bookingId, customerId) => {
  // Status fetch karo taake ID match ho sake
  const Status = (await import("../model/statusModel.js")).default;
  const completedStatus = await Status.findOne({
    name: "COMPLETED",
    type: "BOOKING",
  });

  if (!completedStatus) {
    return null;
  }

  return Booking.findOne({
    _id: bookingId,
    customerId,
    statusId: completedStatus._id,
    deletedAt: null,
  });
};

// Confirmed visits that started at or before the given Karachi date and time.
export const findConfirmedStartedBefore = async (dateStr, timeStr, limit = 100) => {
  const confirmed = await Status.findOne({
    type: "BOOKING",
    name: "CONFIRMED",
    deletedAt: null,
  })
    .select("_id")
    .lean();
  if (!confirmed) return [];
  const day = new Date(`${dateStr}T00:00:00.000Z`);
  return Booking.find({
    statusId: confirmed._id,
    deletedAt: null,
    $or: [
      { bookingDate: { $lt: day } },
      { bookingDate: day, startTime: { $lte: timeStr } },
    ],
  })
    .populate("statusId", "name type")
    .sort({ bookingDate: 1, startTime: 1 })
    .limit(limit);
};

// The server's own no-show: only while the visit is still confirmed, so a
// barber who starts it at the same moment is never overwritten.
export const markConfirmedBookingAsNoShow = async (bookingId) => {
  const [confirmed, noShow] = await Promise.all([
    Status.findOne({ type: "BOOKING", name: "CONFIRMED", deletedAt: null }).select("_id").lean(),
    Status.findOne({ type: "BOOKING", name: "NO_SHOW", deletedAt: null }).select("_id").lean(),
  ]);
  if (!confirmed || !noShow) return null;
  return Booking.findOneAndUpdate(
    { _id: bookingId, statusId: confirmed._id, deletedAt: null },
    { $set: { statusId: noShow._id, isActive: false } },
    { returnDocument: "after" },
  );
};

export const markBookingAsNoShow = async (bookingId, barberUserId) => {
  const noShowStatus = await Status.findOne({
    name: "NO_SHOW",
    type: "BOOKING",
  });

  if (!noShowStatus) {
    return null;
  }

  return Booking.findOneAndUpdate(
    { _id: bookingId, barberId: barberUserId, deletedAt: null },
    { $set: { statusId: noShowStatus._id, isActive: false } },
    { returnDocument: "after" },
  );
};

export const findBookingsByBarberPaginated = async (
  barberUserId,
  options = {},
) => {
  const { page = 1, limit = 10, statusName = null, branchId = null } = options;
  const skip = (page - 1) * limit;

  const filter = {
    barberId: barberUserId,
    deletedAt: null,
  };
  // A salon owner only sees the bookings made at their own salon, not the ones
  // the barber had before moving there.
  if (branchId) filter.branchId = branchId;

  // Status filter (optional)
  if (statusName) {
    const status = await Status.findOne({ name: statusName, type: "BOOKING" });
    if (!status) {
      return { bookings: [], total: 0, page, limit, totalPages: 0 };
    }
    filter.statusId = status._id;
  }

  const [bookings, total] = await Promise.all([
    Booking.find(filter)
      .populate("customerId", "name phone profilePhoto")
      .populate("statusId", "name type")
      .populate("branchId", "name")
      .sort({ bookingDate: -1, startTime: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Booking.countDocuments(filter),
  ]);

  return {
    bookings,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
};

export const getBarberLifetimeStats = async (
  barberUserIds,
  completedStatusId,
) => {
  if (!barberUserIds || barberUserIds.length === 0) return [];
  if (!completedStatusId) return [];

  return await Booking.aggregate([
    {
      $match: {
        barberId: { $in: barberUserIds },
        statusId: completedStatusId,
        deletedAt: null,
      },
    },
    {
      $group: {
        _id: "$barberId",
        completedBookings: { $sum: 1 },
        totalRevenue: { $sum: "$totalAmount" },
      },
    },
  ]);
};

// Find active bookings of a barber within a date range (for owner leave toggle)
export const findActiveBookingsInDateRange = async (
  barberUserId,
  fromDate,
  toDate,
) => {
  const activeStatuses = await Status.find({
    type: "BOOKING",
    name: {
      $in: [
        "CONFIRMED",
        "IN_PROGRESS",
        "PENDING_BARBER",
        "PENDING_CUSTOMER",
        "PENDING_BARBER_APPROVAL",
        "PENDING_CUSTOMER_RESCHEDULE",
      ],
    },
  }).select("_id");

  return Booking.find({
    barberId: barberUserId,
    bookingDate: { $gte: fromDate, $lte: toDate },
    statusId: { $in: activeStatuses.map((s) => s._id) },
    deletedAt: null,
  })
    .populate("customerId", "name phone email")
    .populate("statusId", "name")
    .sort({ bookingDate: 1, startTime: 1 })
    .lean();
};

// Reassign booking to substitute barber
export const reassignBookingBarber = async (
  bookingId,
  branchId,
  newBarberUserId,
) => {
  return Booking.findOneAndUpdate(
    {
      _id: bookingId,
      branchId,
      deletedAt: null,
    },
    {
      $set: { barberId: newBarberUserId },
    },
    { returnDocument: "after" },
  )
    .populate("customerId", "name phone")
    .populate("barberId", "name phone")
    .populate("statusId", "name")
    .lean();
};

export const findBookingByIdAndBranch = async (bookingId, branchId) => {
  return await Booking.findOne({
    _id: bookingId,
    branchId: branchId,
    deletedAt: null,
  }).lean();
};
export const findOffPeakBookingForBarber = async (bookingId, barberUserId) => {
  return Booking.findOne({
    _id: bookingId,
    barberId: barberUserId,
    isOffPeakBooking: true,
    deletedAt: null,
  })
    .populate("statusId", "name type")
    .lean();
};

// Status change that only happens if nobody else changed the booking meanwhile.
export const updateBookingIfStatus = async (bookingId, fromStatusId, update) => {
  return Booking.findOneAndUpdate(
    { _id: bookingId, statusId: fromStatusId, deletedAt: null },
    { $set: update },
    { returnDocument: "after" },
  );
};

// Only for undoing a booking whose payment record could not be saved.
export const removeUnpaidBooking = async (bookingId) => {
  return Booking.deleteOne({ _id: bookingId });
};

// Past bookings of one barber, used to measure how busy each time usually is.
export const findBarberBookingHistory = async (barberUserId, from, before, statusIds) =>
  Booking.find({
    barberId: barberUserId,
    statusId: { $in: statusIds },
    bookingDate: { $gte: from, $lt: before },
    deletedAt: null,
  })
    .select("bookingDate startTime endTime")
    .lean();

// Bookings of a customer in any of the given statuses.
export const findBookingsByCustomerInStatuses = async (customerId, names) => {
  const statuses = await Status.find({ type: "BOOKING", name: { $in: names } })
    .select("_id")
    .lean();

  return Booking.find({
    customerId,
    statusId: { $in: statuses.map((s) => s._id) },
    deletedAt: null,
  })
    .populate("statusId", "name")
    .lean();
};

// Marks timed-out holds as EXPIRED and returns the bookings that were changed.
export const expireStaleHolds = async (barberUserId) => {
  const statuses = await Status.find({
    type: "BOOKING",
    name: { $in: ["PENDING_BARBER", "PENDING_CUSTOMER", "EXPIRED"] },
  }).lean();
  const expired = statuses.find((s) => s.name === "EXPIRED");
  if (!expired) return [];

  const stale = {
    statusId: { $in: statuses.filter((s) => s !== expired).map((s) => s._id) },
    holdExpiresAt: { $lt: new Date() },
    deletedAt: null,
    ...(barberUserId && { barberId: barberUserId }),
  };

  const changed = [];
  for (const booking of await Booking.find(stale).lean()) {
    const updated = await Booking.findOneAndUpdate(
      { ...stale, _id: booking._id },
      { $set: { statusId: expired._id, holdExpiresAt: null, isActive: false } },
    );
    // previousHold tells the caller how long ago the timer ran out.
    if (updated) {
      const previous = statuses.find(
        (s) => String(s._id) === String(booking.statusId),
      );
      changed.push({ ...booking, previousStatus: previous?.name });
    }
  }
  return changed;
};

// ==========================================
// PHASE 11: SUBSTITUTE BARBER
// ==========================================

// Paid bookings that have not started and could be given to another barber.
// `branchId` and `barberUserId` are optional filters.
export const findSubstitutableBookings = async ({
  branchId = null,
  barberUserId = null,
  fromDate,
  toDate = null,
}) => {
  const statuses = await Status.find({
    type: "BOOKING",
    name: { $in: ["CONFIRMED", "PENDING_BARBER_APPROVAL"] },
  }).select("_id");

  const query = {
    statusId: { $in: statuses.map((s) => s._id) },
    bookingDate: toDate ? { $gte: fromDate, $lte: toDate } : { $gte: fromDate },
    deletedAt: null,
  };
  if (branchId) query.branchId = branchId;
  if (barberUserId) query.barberId = barberUserId;

  return Booking.find(query)
    .populate("statusId", "name type")
    .populate("customerId", "name phone profilePhoto")
    .populate("barberId", "name phone")
    .sort({ bookingDate: 1, startTime: 1 })
    .lean();
};

export const findBookingInBranchWithStatus = async (bookingId, branchId) => {
  return Booking.findOne({ _id: bookingId, branchId, deletedAt: null })
    .populate("statusId", "name type")
    .populate("customerId", "name phone profilePhoto");
};

// How many visits this customer has completed with each barber.
export const countCompletedVisitsByBarber = async (
  customerId,
  barberUserIds,
  completedStatusId,
) => {
  const rows = await Booking.aggregate([
    {
      $match: {
        customerId,
        barberId: { $in: barberUserIds },
        statusId: completedStatusId,
        deletedAt: null,
      },
    },
    { $group: { _id: "$barberId", visits: { $sum: 1 } } },
  ]);
  return Object.fromEntries(rows.map((r) => [String(r._id), r.visits]));
};

// The fields the M7 automation checks again before it messages a customer.
// P4-43: what the review request needs to recheck a visit.
export const findBookingForReviewRequest = async (bookingId) =>
  Booking.findById(bookingId)
    .select("customerId branchId statusId actualEndTime updatedAt deletedAt")
    .populate("statusId", "name")
    .lean();

export const findBookingForAutomation = async (bookingId) =>
  Booking.findById(bookingId)
    .select("customerId statusId remainingPaid totalAmount deletedAt")
    .populate("statusId", "name")
    .lean();
