import Booking from "../../model/bookingModel.js";
import Status from "../../model/statusModel.js";
import WhatsAppReminder from "../../model/whatsappReminderModel.js";
import { sendWhatsAppTemplate } from "./whatsappCloudApiService.js";

const TIMEZONE_OFFSET = "+05:00";

const getAppointmentDateTime = (booking) => {
  const date = new Date(booking.bookingDate)
    .toISOString()
    .slice(0, 10);

  const [hours, minutes] = booking.startTime
    .split(":")
    .map(Number);

  const formattedTime =
    `${String(hours).padStart(2, "0")}:` +
    `${String(minutes).padStart(2, "0")}`;

  return new Date(
    `${date}T${formattedTime}:00${TIMEZONE_OFFSET}`,
  );
};

const getDisplayDate = (booking) => {
  const date = new Date(booking.bookingDate)
    .toISOString()
    .slice(0, 10);

  return new Date(`${date}T12:00:00+05:00`).toLocaleDateString(
    "en-PK",
    {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Karachi",
    },
  );
};

const reminderTypes = [
  { type: "24H", milliseconds: 24 * 60 * 60 * 1000 },
  { type: "1H", milliseconds: 60 * 60 * 1000 },
];

const getConfirmedStatus = async () => {
  return Status.findOne({
    name: "CONFIRMED",
    type: "BOOKING",
    deletedAt: null,
  }).select("_id").lean();
};

const syncBookingReminders = async (booking, now) => {
  const appointmentAt = getAppointmentDateTime(booking);

  if (
    Number.isNaN(appointmentAt.getTime()) ||
    appointmentAt <= now
  ) {
    return;
  }

  for (const item of reminderTypes) {
    const scheduledAt = new Date(
      appointmentAt.getTime() - item.milliseconds,
    );

    const existing = await WhatsAppReminder.findOne({
      bookingId: booking._id,
      reminderType: item.type,
    });

    // Reminder ka time already pass ho gaya hai.
    if (scheduledAt <= now) {
      if (
        existing &&
        ["PENDING", "FAILED"].includes(existing.status)
      ) {
        existing.status = "CANCELLED";
        existing.error = "Reminder scheduled time has passed";
        await existing.save();
      }

      continue;
    }

    // Reminder pehle create nahi hua.
    if (!existing) {
      try {
        await WhatsAppReminder.create({
          bookingId: booking._id,
          reminderType: item.type,
          scheduledAt,
          status: "PENDING",
          nextAttemptAt: scheduledAt,
        });
      } catch (error) {
        if (error.code !== 11000) {
          throw error;
        }
      }

      continue;
    }

    // Check karo appointment reschedule hui hai ya nahi.
    const scheduleChanged =
      new Date(existing.scheduledAt).getTime() !==
      scheduledAt.getTime();

    // Already sent reminder ko dobara send nahi karna.
    if (existing.status === "SENT") {
      continue;
    }

    // Processing reminder ko modify nahi karna.
    if (existing.status === "PROCESSING") {
      continue;
    }

    // Sirf changed schedule par reminder update/reactivate karo.
    if (
      scheduleChanged &&
      ["PENDING", "FAILED", "CANCELLED"].includes(existing.status)
    ) {
      existing.scheduledAt = scheduledAt;
      existing.nextAttemptAt = scheduledAt;
      existing.status = "PENDING";
      existing.error = null;
      existing.lastAttemptAt = null;
      existing.attempts = 0;

      await existing.save();
    }
  }
};

const getReminderParameters = (booking, reminderType) => {
  const customer = booking.customerId;
  const branch = booking.branchId;

  return [
    customer.name || "Customer",
    reminderType === "24H" ? "24 hours" : "1 hour",
    branch?.name || "TRIMLY Salon",
    getDisplayDate(booking),
    booking.startTime,
    booking.appointmentCode,
  ];
};

const processReminder = async (reminder) => {
  const now = new Date();

  const claimed = await WhatsAppReminder.findOneAndUpdate(
    {
      _id: reminder._id,
      status: { $in: ["PENDING", "FAILED"] },
      nextAttemptAt: { $lte: now },
    },
    {
      $set: {
        status: "PROCESSING",
        lastAttemptAt: now,
      },
      $inc: {
        attempts: 1,
      },
    },
    { new: true },
  );

  if (!claimed) return;

  try {
    const booking = await Booking.findOne({
      _id: claimed.bookingId,
      deletedAt: null,
    })
      .populate("customerId", "name phone")
      .populate("branchId", "name")
      .populate("statusId", "name")
      .lean();

    if (
      !booking ||
      booking.statusId?.name !== "CONFIRMED"
    ) {
      await WhatsAppReminder.findByIdAndUpdate(claimed._id, {
        $set: {
          status: "CANCELLED",
          error: "Booking is no longer confirmed",
        },
      });

      return;
    }

    const appointmentAt = getAppointmentDateTime(booking);

    if (appointmentAt <= new Date()) {
      await WhatsAppReminder.findByIdAndUpdate(claimed._id, {
        $set: {
          status: "CANCELLED",
          error: "Appointment time has passed",
        },
      });

      return;
    }

    if (!booking.customerId?.phone) {
      throw new Error("CUSTOMER_PHONE_NOT_FOUND");
    }

    const result = await sendWhatsAppTemplate(
      booking.customerId.phone,
      getReminderParameters(booking, claimed.reminderType),
    );

    await WhatsAppReminder.findByIdAndUpdate(claimed._id, {
      $set: {
        status: "SENT",
        sentAt: new Date(),
        messageId: result.messageId,
        deliveryStatus: "sent",
        error: null,
      },
    });

    console.log(
      `WhatsApp ${claimed.reminderType} reminder sent for booking ${booking.appointmentCode}`,
    );
  } catch (error) {
    console.error("Reminder sending failed:", error.message);

    await WhatsAppReminder.findByIdAndUpdate(claimed._id, {
      $set: {
        status: "FAILED",
        error: error.message,
        nextAttemptAt: new Date(Date.now() + 15 * 60 * 1000),
      },
    });
  }
};

export const runWhatsAppReminderCycle = async () => {
  const now = new Date();

  const confirmedStatus = await getConfirmedStatus();

  if (!confirmedStatus) {
    console.error("CONFIRMED booking status not found");
    return;
  }

  // bookingDate database mein date-only UTC value ke taur par stored hai.
  // One-day buffer timezone boundary ko cover karta hai.
  const dateStart = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() - 1,
    ),
  );

  const dateEnd = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() + 4,
    ),
  );

  const bookings = await Booking.find({
    statusId: confirmedStatus._id,
    bookingDate: {
      $gte: dateStart,
      $lt: dateEnd,
    },
    deletedAt: null,
  })
    .populate("customerId", "name phone")
    .populate("branchId", "name")
    .populate("statusId", "name")
    .lean();

  for (const booking of bookings) {
    await syncBookingReminders(booking, now);
  }

  const dueReminders = await WhatsAppReminder.find({
    status: { $in: ["PENDING", "FAILED"] },
    scheduledAt: { $lte: now },
    nextAttemptAt: { $lte: now },
  })
    .sort({ scheduledAt: 1 })
    .limit(50)
    .lean();

  for (const reminder of dueReminders) {
    await processReminder(reminder);
  }
};

export const triggerReminderForTesting = async (
  bookingId,
  reminderType,
) => {
  if (!["24H", "1H"].includes(reminderType)) {
    throw new Error("INVALID_REMINDER_TYPE");
  }

  const booking = await Booking.findOne({
    _id: bookingId,
    deletedAt: null,
  })
    .populate("statusId", "name")
    .lean();

  if (!booking || booking.statusId?.name !== "CONFIRMED") {
    throw new Error("BOOKING_NOT_CONFIRMED");
  }

  if (getAppointmentDateTime(booking) <= new Date()) {
    throw new Error("APPOINTMENT_ALREADY_PASSED");
  }

  const reminder = await WhatsAppReminder.findOneAndUpdate(
    {
      bookingId,
      reminderType,
    },
    {
      $set: {
        status: "PENDING",
        scheduledAt: new Date(),
        nextAttemptAt: new Date(),
        error: null,
      },
    },
    {
      new: true,
      upsert: true,
      setDefaultsOnInsert: true,
    },
  );

  await processReminder(reminder);

  return WhatsAppReminder.findById(reminder._id).lean();
};