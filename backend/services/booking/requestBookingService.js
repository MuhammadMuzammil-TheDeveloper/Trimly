// services/booking/requestBookingService.js
import * as bookingRepository from "../../repository/bookingRepository.js";
import * as barberProfileRepository from "../../repository/barberProfileRepository.js";
import * as serviceRepository from "../../repository/serviceRepository.js";
import Status from "../../model/statusModel.js";
import mongoose from "mongoose";
import { getIO } from "../../config/socket.js";

export const requestBookingWithTimer = async (customerId, payload) => {
  const { barberProfileId, serviceIds, date, startTime } = payload;

  if (!mongoose.isValidObjectId(barberProfileId)) {
    throw new Error("BARBER_NOT_FOUND");
  }
  if (!Array.isArray(serviceIds) || serviceIds.length === 0) {
    throw new Error("INVALID_SERVICES");
  }
  if (new Set(serviceIds.map(String)).size !== serviceIds.length) {
    throw new Error("INVALID_SERVICES");
  }
  if (!serviceIds.every((id) => mongoose.isValidObjectId(id))) {
    throw new Error("INVALID_SERVICES");
  }
  if (
    typeof startTime !== "string" ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)
  ) {
    throw new Error("INVALID_START_TIME");
  }
  if (
    typeof date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(Date.parse(`${date}T00:00:00.000Z`)) ||
    new Date(`${date}T00:00:00.000Z`).toISOString().slice(0, 10) !== date
  ) {
    throw new Error("INVALID_DATE");
  }

  const barber =
    await barberProfileRepository.findBarberProfile(barberProfileId);
  if (!barber) throw new Error("BARBER_NOT_FOUND");

  if (barber.unavailableFrom && barber.unavailableTo) {
    const fromStr = new Date(barber.unavailableFrom).toISOString().slice(0, 10);
    const toStr = new Date(barber.unavailableTo).toISOString().slice(0, 10);

    if (date >= fromStr && date <= toStr) {
      throw new Error("BARBER_UNAVAILABLE_ON_DATE");
    }
  }

  const services = await serviceRepository.findServicesByIds(
    serviceIds,
    barber.currentBranchId,
  );
  if (services.length !== serviceIds.length) {
    throw new Error("INVALID_SERVICES");
  }

  let totalDuration = 0;
  let totalAmount = 0;
  const servicesSnapshot = services.map((s) => {
    totalDuration += s.durationMinutes;
    totalAmount += s.price;
    return {
      serviceId: s._id,
      name: s.name,
      price: s.price,
      durationMinutes: s.durationMinutes,
    };
  });

  // Sir's 15-min buffer (cleanup/next-customer prep time)
  const BUFFER_MINUTES = 15;
  const totalBlockedDuration = totalDuration + BUFFER_MINUTES;

  const [startHour, startMin] = startTime.split(":").map(Number);
  const endTotalMin = startHour * 60 + startMin + totalBlockedDuration;
  if (endTotalMin > 24 * 60) {
    throw new Error("INVALID_BOOKING_DURATION");
  }
  const endTime = `${String(Math.floor(endTotalMin / 60)).padStart(2, "0")}:${String(endTotalMin % 60).padStart(2, "0")}`;

  const bookingDate = new Date(`${date}T00:00:00.000Z`);
  const bookingDateEnd = new Date(bookingDate.getTime() + 24 * 60 * 60 * 1000);

  const conflicts = await bookingRepository.findOverlappingBookings({
    barberUserId: barber.userId,
    dateStart: bookingDate,
    dateEnd: bookingDateEnd,
    startTime,
    endTime,
  });

  const activeConflict = conflicts.some((c) => {
    const statusName = c.statusId?.name;
    if (
      [
        "CONFIRMED",
        "IN_PROGRESS",
        "COMPLETED",
        "PENDING_CUSTOMER_RESCHEDULE",
        "PENDING_BARBER_APPROVAL",
      ].includes(statusName)
    ) {
      return true;
    }
    if (
      ["PENDING_BARBER", "PENDING_CUSTOMER"].includes(statusName) &&
      c.holdExpiresAt &&
      new Date(c.holdExpiresAt) > new Date()
    ) {
      return true;
    }
    return false;
  });

  if (activeConflict) {
    const queueService = await import("./queueService.js");
    const queueResult = await queueService.addToQueue({
      barberId: barber.userId,
      branchId: barber.currentBranchId,
      customerId,
      bookingDate,
      startTime,
      endTime,
      serviceIds,
    });
    return queueResult;
  }

  const pendingStatus = await Status.findOne({
    name: "PENDING_BARBER",
    type: "BOOKING",
  });
  if (!pendingStatus) {
    throw new Error("PENDING_STATUS_NOT_FOUND");
  }

  const holdExpiresAt = new Date(Date.now() + 2 * 60 * 1000);
  const depositAmount = totalAmount * 0.3;

  let booking;
  try {
    booking = await bookingRepository.createPendingBooking({
      appointmentCode: `TRM-${Math.random().toString(36).substring(2, 14).toUpperCase()}`,
      customerId,
      barberId: barber.userId,
      branchId: barber.currentBranchId,
      statusId: pendingStatus._id,
      bookingDate,
      startTime,
      endTime,
      services: servicesSnapshot,
      totalAmount,
      depositAmount,
      bufferMinutes: BUFFER_MINUTES,
      isOffPeakBooking: false,
      holdExpiresAt,
      isActive: true,
    });
  } catch (err) {
    if (err.code === 11000) {
      const queueService = await import("./queueService.js");
      return await queueService.addToQueue({
        barberId: barber.userId,
        branchId: barber.currentBranchId,
        customerId,
        bookingDate,
        startTime,
        endTime,
        serviceIds,
      });
    }
    throw err;
  }

  try {
    const notificationBooking =
      await bookingRepository.findBookingNotificationById(booking._id);
    getIO()
      .to(`barber:${String(booking.barberId)}`)
      .emit("booking:new-request", {
        bookingId: String(booking._id),
        appointmentCode: booking.appointmentCode,
        customer: {
          id: String(customerId),
          name: notificationBooking?.customerId?.name || "Customer",
          profilePhoto: notificationBooking?.customerId?.profilePhoto || null,
        },
        branch: {
          name: notificationBooking?.branchId?.name || "",
        },
        services: servicesSnapshot,
        date,
        startTime,
        endTime,
        totalDuration,
        blockedDuration: totalBlockedDuration,
        bufferMinutes: BUFFER_MINUTES,
        totalAmount,
        depositAmount,
        holdExpiresAt: booking.holdExpiresAt,
        status: "PENDING_BARBER",
      });
  } catch (socketError) {
    console.error("Booking notification error:", socketError.message);
  }

  return {
    bookingId: booking._id,
    appointmentCode: booking.appointmentCode,
    customerId,
    barberId: barber.userId,
    branchId: barber.currentBranchId,
    services: servicesSnapshot,
    date,
    startTime,
    endTime,
    totalDuration,
    blockedDuration: totalBlockedDuration,
    bufferMinutes: BUFFER_MINUTES,
    totalAmount,
    depositAmount,
    holdExpiresAt,
    status: "PENDING_BARBER",
    message: "Booking requested. Barber has 2 minutes to accept.",
  };
};