import { calculateDeposit } from "../../config/bookingRules.js";
// services/booking/requestBookingService.js
import * as bookingRepository from "../../repository/bookingRepository.js";
import * as barberProfileRepository from "../../repository/barberProfileRepository.js";
import * as serviceRepository from "../../repository/serviceRepository.js";
import * as barberBreakRepository from "../../repository/barberBreakRepository.js";
import * as barberScheduleRepository from "../../repository/barberScheduleRepository.js";
import Status from "../../model/statusModel.js";
import * as paymentFlow from "./offPeakBookingService.js";
import {
  getBookingFlow,
  getKarachiNow,
  leaveWindowsOn,
  overlapsLeave,
} from "./bookingFlowService.js";
import mongoose from "mongoose";
import {
  isDateTooFar,
  loadSalonHours,
  salonRefusal,
} from "./salonHoursService.js";
import { isBarberBranchPublic } from "../customer/publicBranchGate.js";
import {
  BUFFER_MINUTES,
  MAX_CLOSING_OVERSHOOT_MINUTES,
  HOLD_STATUSES,
  isBlockingStatus,
} from "../../config/bookingRules.js";
import { assertNoActiveBooking } from "./customerLimitService.js";
import {
  barberLockKey,
  processBarberQueue,
  releaseExpiredHolds,
} from "./queuePromotionService.js";
import {
  emitNewBookingRequest,
  notifyBookingRequest,
} from "../notification/notificationService.js";
import { addToQueue } from "./queueService.js";
import { withLock } from "../../utils/keyedLock.js";
import { priceServicesForSlot } from "./servicePricingService.js";
import {
  attachQuoteToBooking,
  checkQuoteForBooking,
  consumeQuote,
  loyaltyRefusal,
  releaseQuote,
  selectionKeyOf,
} from "../customer/loyaltyService.js";

const DAYS_OF_WEEK = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];

const timeToMinutes = (time) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

const startsInPast = (date, startTime) =>
  new Date(`${date}T${startTime}:00.000+05:00`) <= new Date();

// Requests for one barber, and requests of one customer, are handled one at a
// time so two of them cannot both pass the checks.
export const requestBookingWithTimer = async (customerId, payload) => {
  const barber = mongoose.isValidObjectId(payload?.barberProfileId)
    ? await barberProfileRepository.findBarberProfile(payload.barberProfileId)
    : null;

  return withLock(barberLockKey(barber?.userId), () =>
    withLock(`customer:${customerId}`, () =>
      createRequest(customerId, payload),
    ),
  );
};

const createRequest = async (customerId, payload) => {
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
  if (isDateTooFar(date)) {
    throw new Error("DATE_TOO_FAR");
  }

  const barber =
    await barberProfileRepository.findBarberProfile(barberProfileId);
  // A salon that is not approved cannot take bookings; it looks like no barber.
  if (!barber || !(await isBarberBranchPublic(barber))) {
    throw new Error("BARBER_NOT_FOUND");
  }

  // A barber who is on a break right now takes no requests at all.
  const now = getKarachiNow();
  const [runningBreak] = await barberBreakRepository.findActiveBreaksForProfiles(
    [barber._id],
    now.date,
    now.time,
  );
  if (runningBreak) {
    const error = new Error("BARBER_ON_BREAK_NOW");
    error.details = { endTime: runningBreak.endTime };
    throw error;
  }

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

  // Service discounts for this exact date and start time (Karachi).
  const pricing = await priceServicesForSlot({
    branchId: barber.currentBranchId,
    services,
    date,
    startTime,
  });
  const totalDuration = services.reduce((sum, s) => sum + s.durationMinutes, 0);
  const totalAmount = pricing.subtotal;
  const servicesSnapshot = pricing.lines.map((l) => ({
    serviceId: l.serviceId,
    name: l.name,
    price: l.price,
    originalPrice: l.originalPrice,
    discountPercentage: l.discountPercentage,
    durationMinutes: l.durationMinutes,
  }));

  // 15-min buffer (cleanup/next-customer prep time), see config/bookingRules.js
  const totalBlockedDuration = totalDuration + BUFFER_MINUTES;

  const [startHour, startMin] = startTime.split(":").map(Number);
  const endTotalMin = startHour * 60 + startMin + totalBlockedDuration;
  if (endTotalMin > 24 * 60) {
    throw new Error("INVALID_BOOKING_DURATION");
  }
  const endTime = `${String(Math.floor(endTotalMin / 60)).padStart(2, "0")}:${String(endTotalMin % 60).padStart(2, "0")}`;

  const bookingDate = new Date(`${date}T00:00:00.000Z`);
  const bookingDateEnd = new Date(bookingDate.getTime() + 24 * 60 * 60 * 1000);

  // Weekly schedule validation (working day, working hours, scheduled break).
  // Uses the service end (start + total duration, WITHOUT the cleanup buffer),
  // the same end the available-slots API uses when it offers a slot, so a slot
  // the customer was shown is never rejected here.
  // A booking may start before closing time and run past it, by at most
  // MAX_CLOSING_OVERSHOOT_MINUTES. Such a booking is flagged so the barber is
  // warned and can reject it.
  const dayOfWeek = DAYS_OF_WEEK[bookingDate.getUTCDay()];
  const schedule = await barberScheduleRepository.findScheduleByDay(
    barberProfileId,
    dayOfWeek,
  );

  if (!schedule || schedule.isWorkingDay === false) {
    throw new Error("BARBER_NOT_WORKING_THIS_DAY");
  }

  const scheduleStartMin = timeToMinutes(schedule.startTime);
  const scheduleEndMin = timeToMinutes(schedule.endTime);
  const serviceStartMin = startHour * 60 + startMin;
  const serviceEndMin = serviceStartMin + totalDuration;

  if (
    serviceStartMin < scheduleStartMin ||
    serviceStartMin >= scheduleEndMin ||
    serviceEndMin - scheduleEndMin > MAX_CLOSING_OVERSHOOT_MINUTES
  ) {
    throw new Error("OUTSIDE_WORKING_HOURS");
  }

  const salonProblem = salonRefusal(
    await loadSalonHours(barber.currentBranchId),
    date,
    serviceStartMin,
    serviceEndMin,
  );
  if (salonProblem) {
    throw new Error(salonProblem);
  }

  const exceedsWorkingHours = serviceEndMin > scheduleEndMin;

  if (schedule.breakStart && schedule.breakEnd) {
    const scheduleBreakStartMin = timeToMinutes(schedule.breakStart);
    const scheduleBreakEndMin = timeToMinutes(schedule.breakEnd);

    if (
      serviceStartMin < scheduleBreakEndMin &&
      serviceEndMin > scheduleBreakStartMin
    ) {
      throw new Error("OVERLAPS_BREAK");
    }
  }

  // Pehle se calculate shuda values
  // Service end without the buffer: cleanup time may run into a break.
  const bookingStartMin = startHour * 60 + startMin;
  const bookingEndMin = serviceEndMin;

  const dayBreaks = await barberBreakRepository.findBreaksByDate(
    barber._id,
    date,
  );

  const isDuringBreak = dayBreaks.some((brk) => {
    const [bStartH, bStartM] = brk.startTime.split(":").map(Number);
    const [bEndH, bEndM] = brk.endTime.split(":").map(Number);
    const breakStartMin = bStartH * 60 + bStartM;
    const breakEndMin = bEndH * 60 + bEndM;

    return bookingStartMin < breakEndMin && bookingEndMin > breakStartMin;
  });

  if (isDuringBreak) {
    throw new Error("BARBER_ON_BREAK");
  }

  const { flow, offPeakDate, leaves } = await getBookingFlow(barber);

  if (
    overlapsLeave(leaveWindowsOn(leaves, date), serviceStartMin, serviceEndMin)
  ) {
    throw new Error("BARBER_ON_LEAVE");
  }

  // The owner switched this barber off: no new bookings of either kind.
  if (barber.isAvailable === false) {
    throw new Error("BARBER_UNAVAILABLE_ON_DATE");
  }

  const isOffPeak = flow === "OFF_PEAK";
  if (isOffPeak) {
    if (date !== offPeakDate) {
      const error = new Error("OFF_PEAK_DATE_NOT_ALLOWED");
      error.details = { date: offPeakDate };
      throw error;
    }
    const startsAt = paymentFlow.getAppointmentTime(date, startTime);
    if (
      startsAt.getTime() - Date.now() <=
      paymentFlow.OFF_PEAK_CUTOFF_MINUTES * 60 * 1000
    ) {
      throw new Error("OFF_PEAK_TOO_SOON");
    }
  }

  if (startsInPast(date, startTime)) {
    throw new Error("START_TIME_PASSED");
  }

  // Close timed-out holds and let earlier queued customers go first.
  await releaseExpiredHolds(barber.userId);
  await processBarberQueue(barber.userId);
  await assertNoActiveBooking(customerId);

  // Spending points: the quote must belong to this customer and to exactly this
  // booking (barber, services and prices, date, time). Nothing is changed yet.
  const wantsPoints =
    payload.quoteId !== undefined || payload.redeemPoints !== undefined;
  const redemption = wantsPoints
    ? await checkQuoteForBooking(customerId, {
        quoteId: payload.quoteId,
        redeemPoints: payload.redeemPoints,
        selection: selectionKeyOf({
          barberProfileId,
          services: servicesSnapshot,
          date,
          startTime,
        }),
        subtotal: totalAmount,
      })
    : null;
  const quoteInQueue = () =>
    loyaltyRefusal(
      "REDEMPTION_NOT_AVAILABLE_IN_QUEUE",
      "Points cannot be used when joining a queue. Request again without points.",
    );

  const conflicts = await bookingRepository.findOverlappingBookings({
    barberUserId: barber.userId,
    dateStart: bookingDate,
    dateEnd: bookingDateEnd,
    startTime,
    endTime,
  });

  const blocking = conflicts.filter((c) =>
    isBlockingStatus(c.statusId?.name, c.holdExpiresAt),
  );
  const activeConflict = blocking.length > 0;

  // The customer pays the price after the discount; the deposit follows it.
  const chargedTotal = redemption ? redemption.totalAmount : totalAmount;
  const depositAmount = calculateDeposit(chargedTotal);
  // The customer saw a different total (a discount ended or was cancelled):
  // nothing is created, the app asks for a fresh quote.
  if (
    payload.expectedTotalAmount !== undefined &&
    payload.expectedTotalAmount !== chargedTotal
  ) {
    throw loyaltyRefusal(
      "PRICE_CHANGED",
      "The price changed. Check the price again.",
      409,
      { currentTotalAmount: chargedTotal, currentDepositAmount: depositAmount },
    );
  }
  const loyaltyFields = {
    originalSubtotalAmount: pricing.originalSubtotal,
    serviceDiscountAmount: pricing.serviceDiscountAmount,
    subtotalAmount: totalAmount,
    ...(redemption && {
      loyaltyDiscountAmount: redemption.discountAmount,
      loyaltyPointsRedeemed: redemption.pointsToRedeem,
      loyaltyQuoteId: redemption.quoteId,
    }),
  };
  const priceSummary = {
    originalSubtotal: pricing.originalSubtotal,
    serviceDiscountAmount: pricing.serviceDiscountAmount,
    remainingAmount: Math.round((chargedTotal - depositAmount) * 100) / 100,
    subtotal: totalAmount,
    discountAmount: redemption?.discountAmount ?? 0,
    pointsToRedeem: redemption?.pointsToRedeem ?? 0,
    quoteId: redemption?.quoteId ?? null,
  };

  if (isOffPeak) {
    // Paid slots are never queued: the slot is either free or taken.
    if (activeConflict) throw new Error("SLOT_NOT_AVAILABLE");

    let offPeak;
    if (redemption) await consumeQuote(customerId, redemption.quoteId);
    try {
      offPeak = await paymentFlow.createPaidOffPeakBooking({
        customerId,
        barberId: barber.userId,
        branchId: barber.currentBranchId,
        bookingDate,
        startTime,
        endTime,
        services: servicesSnapshot,
        totalAmount: chargedTotal,
        depositAmount,
        bufferMinutes: BUFFER_MINUTES,
        exceedsWorkingHours,
        ...loyaltyFields,
      });
      if (redemption) await attachQuoteToBooking(redemption.quoteId, offPeak._id);
    } catch (error) {
      if (redemption) await releaseQuote(redemption.quoteId);
      if (error.code === 11000) throw new Error("SLOT_NOT_AVAILABLE");
      throw error;
    }

    return {
      bookingId: offPeak._id,
      appointmentCode: offPeak.appointmentCode,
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
      ...priceSummary,
      totalAmount: chargedTotal,
      depositAmount,
      holdExpiresAt: null,
      exceedsWorkingHours,
      bookingFlow: "OFF_PEAK",
      status: "PENDING_BARBER_APPROVAL",
      message:
        "Deposit paid. The barber will confirm at least 1 hour before your appointment.",
    };
  }

  if (activeConflict) {
    // Only a request still in progress can be waited for.
    if (blocking.some((c) => !HOLD_STATUSES.includes(c.statusId.name))) {
      throw new Error("SLOT_NOT_AVAILABLE");
    }
    if (redemption) throw quoteInQueue();
    return addToQueue({
      barberId: barber.userId,
      branchId: barber.currentBranchId,
      customerId,
      bookingDate,
      startTime,
      endTime,
      serviceIds,
    });
  }

  const pendingStatus = await Status.findOne({
    name: "PENDING_BARBER",
    type: "BOOKING",
  });
  if (!pendingStatus) {
    throw new Error("PENDING_STATUS_NOT_FOUND");
  }

  const holdExpiresAt = new Date(Date.now() + 2 * 60 * 1000);

  let booking;
  if (redemption) await consumeQuote(customerId, redemption.quoteId);
  try {
    booking = await bookingRepository.createPendingBooking({
      customerId,
      barberId: barber.userId,
      branchId: barber.currentBranchId,
      statusId: pendingStatus._id,
      bookingDate,
      startTime,
      endTime,
      services: servicesSnapshot,
      totalAmount: chargedTotal,
      depositAmount,
      bufferMinutes: BUFFER_MINUTES,
      isOffPeakBooking: false,
      exceedsWorkingHours,
      holdExpiresAt,
      isActive: true,
      ...loyaltyFields,
    });
  } catch (err) {
    if (redemption) {
      await releaseQuote(redemption.quoteId);
      if (err.code === 11000) throw quoteInQueue();
      throw err;
    }
    if (err.code === 11000) {
      return await addToQueue({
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

  if (redemption) await attachQuoteToBooking(redemption.quoteId, booking._id);

  await emitNewBookingRequest(booking);
  // Also saved and pushed, so a barber whose app is in the background still hears.
  await notifyBookingRequest(booking);

  return {
    bookingId: booking._id,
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
    ...priceSummary,
    totalAmount: chargedTotal,
    depositAmount,
    holdExpiresAt,
    exceedsWorkingHours,
    status: "PENDING_BARBER",
    message: "Booking requested. Barber has 2 minutes to accept.",
  };
};