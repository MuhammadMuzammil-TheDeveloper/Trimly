
import Notification from "../model/notificationModel.js";

export const createNotification = async (data) => {
  try {
    const result = await Notification.create(data);

    return {
      notification: result,
      created: true,
    };
  } catch (error) {
    if (error.code === 11000) {
      return {
        notification: null,
        created: false,
      };
    }

    throw error;
  }
};

// For events that can repeat for one booking (a barber may propose a new time
// more than once): replaces the earlier notification of that type.
export const upsertNotification = async (data) => {
  const { userId, bookingId, type, ...fields } = data;
  return Notification.findOneAndUpdate(
    { userId, bookingId, type },
    { $set: { ...fields, isRead: false, readAt: null } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );
};

// ==========================================
// GET USER NOTIFICATIONS
// Only SENT notifications
// ==========================================

export const getUserNotifications = async (
  userId,
  page = 1,
  limit = 20
) => {
  const skip = (page - 1) * limit;

  const filter = {
    userId,
    status: "SENT",
  };

  const [notifications, total] = await Promise.all([
    Notification.find(filter)
      // Older notifications can contain codes. A new reschedule reuses its row.
      .select("-data.appointmentCode")
      .sort({ sentAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),

    Notification.countDocuments(filter),
  ]);

  return {
    notifications,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    },
  };
};

// ==========================================
// GET UNREAD NOTIFICATION COUNT
// ==========================================

export const getUnreadCount = async (userId) => {
  return Notification.countDocuments({
    userId,
    isRead: false,
    status: "SENT",
  });
};

// ==========================================
// MARK SINGLE NOTIFICATION AS READ
// ==========================================

export const markNotificationRead = async (
  userId,
  notificationId
) => {
  return Notification.findOneAndUpdate(
    {
      _id: notificationId,
      userId,
      isRead: false,
      status: "SENT",
    },
    {
      $set: {
        isRead: true,
        readAt: new Date(),
      },
    },
    { returnDocument: "after", projection: { "data.appointmentCode": 0 } }
  );
};

// ==========================================
// MARK ALL NOTIFICATIONS AS READ
// ==========================================

export const markAllNotificationsRead = async (userId) => {
  return Notification.updateMany(
    {
      userId,
      isRead: false,
      status: "SENT",
    },
    {
      $set: {
        isRead: true,
        readAt: new Date(),
      },
    }
  );
};

// Makes the pending "barber is back" reminders of a break due immediately.
export const releaseBreakReminders = async (breakId) => {
  return Notification.updateMany(
    { bookingId: breakId, type: "BREAK_OVER", status: "SCHEDULED" },
    { $set: { scheduledAt: new Date() } },
  );
};

export const findNotificationByUserBookingType = async (userId, bookingId, type) =>
  Notification.findOne({ userId, bookingId, type }).select("_id").lean();
