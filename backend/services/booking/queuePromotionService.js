import { calculateDeposit } from "../../config/bookingRules.js";
import * as bookingRepository from "../../repository/bookingRepository.js";
import * as queueRepository from "../../repository/bookingQueueRepository.js";
import * as barberProfileRepository from "../../repository/barberProfileRepository.js";
import * as barberBreakRepository from "../../repository/barberBreakRepository.js";
import * as barberScheduleRepository from "../../repository/barberScheduleRepository.js";
import * as serviceRepository from "../../repository/serviceRepository.js";
import * as notifications from "../notification/notificationService.js";
import {
  getBookingFlow,
  getKarachiNow,
  leaveWindowsOn,
  overlapsLeave,
} from "./bookingFlowService.js";
import {
  BUFFER_MINUTES,
  MAX_CLOSING_OVERSHOOT_MINUTES,
  HOLD_STATUSES,
  isBlockingStatus,
} from "../../config/bookingRules.js";
import { withLock } from "../../utils/keyedLock.js";
import { priceServicesForSlot } from "./servicePricingService.js";
import { isBarberBranchPublic } from "../customer/publicBranchGate.js";
import { loadSalonHours, salonRefusal } from "./salonHoursService.js";

// Timers and queue entries older than this are closed without telling anyone,
// so starting the job does not flood users about old records.
const NOTIFY_WINDOW_MS = 10 * 60 * 1000;

const DAYS_OF_WEEK = [
  "SUNDAY",
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
];

const toMinutes = (time) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

const toDateString = (value) => new Date(value).toISOString().slice(0, 10);

const startsAt = (date, startTime) =>
  new Date(`${date}T${startTime}:00.000+05:00`);

export const releaseExpiredHolds = async (barberUserId) => {
  const expired = await bookingRepository.expireStaleHolds(barberUserId);

  for (const booking of expired) {
    if (Date.now() - new Date(booking.holdExpiresAt) > NOTIFY_WINDOW_MS) continue;
    await notifications.notifyBookingTimeout(
      booking,
      booking.previousStatus === "PENDING_CUSTOMER"
        ? "The deposit was not paid in time, so the booking was released."
        : "The barber did not respond in time. Please choose another slot or barber.",
    );

    // Tell the barber too when they were waiting for the customer's deposit.
    if (booking.previousStatus === "PENDING_CUSTOMER") {
      await notifications.notifyBarberDepositExpired(booking);
    }
  }
  return expired;
};

const drop = async (entry, reason, slotTaken = false) => {
  await queueRepository.expireQueueEntry(entry._id);
  const passedFor =
    Date.now() - startsAt(toDateString(entry.bookingDate), entry.startTime);
  if (passedFor > NOTIFY_WINDOW_MS) return;

  if (slotTaken) await notifications.notifyQueueSlotTaken(entry);
  else await notifications.notifyQueueExpired(entry, reason);
};

const createFromEntry = async (entry, services, exceedsWorkingHours) => {
  // Priced when the slot is promoted, with the discounts valid for this date and time.
  const pricing = await priceServicesForSlot({
    branchId: entry.branchId,
    services,
    date: toDateString(entry.bookingDate),
    startTime: entry.startTime,
  });
  const totalAmount = pricing.subtotal;

  return bookingRepository.createPendingBooking({
    customerId: entry.customerId,
    barberId: entry.barberId,
    branchId: entry.branchId,
    statusId: (await bookingRepository.findBookingStatus("PENDING_BARBER", "BOOKING"))._id,
    bookingDate: entry.bookingDate,
    startTime: entry.startTime,
    endTime: entry.endTime,
    services: pricing.lines.map((l) => ({
      serviceId: l.serviceId,
      name: l.name,
      price: l.price,
      originalPrice: l.originalPrice,
      discountPercentage: l.discountPercentage,
      durationMinutes: l.durationMinutes,
    })),
    originalSubtotalAmount: pricing.originalSubtotal,
    serviceDiscountAmount: pricing.serviceDiscountAmount,
    subtotalAmount: totalAmount,
    totalAmount,
    depositAmount: calculateDeposit(totalAmount),
    bufferMinutes: BUFFER_MINUTES,
    isOffPeakBooking: false,
    exceedsWorkingHours,
    holdExpiresAt: new Date(Date.now() + 2 * 60 * 1000),
    isActive: true,
  });
};

// Moves one waiting entry forward: promote it, drop it, or leave it waiting.
const handleEntry = async (entry) => {
  const date = toDateString(entry.bookingDate);

  if (startsAt(date, entry.startTime) <= new Date()) {
    return drop(entry, "The time of the slot you were waiting for has passed.");
  }

  const barber = await barberProfileRepository.findProfileByUserId(entry.barberId);
  const onOwnerLeave =
    barber?.unavailableFrom &&
    barber?.unavailableTo &&
    date >= toDateString(barber.unavailableFrom) &&
    date <= toDateString(barber.unavailableTo);
  const unavailable = "The barber is no longer available. Please select another barber.";
  if (!barber || barber.isAvailable === false || onOwnerLeave) {
    return drop(entry, unavailable);
  }
  // A salon that is no longer approved takes no new bookings, queue included.
  if (!(await isBarberBranchPublic(barber))) {
    return drop(entry, "This salon is no longer available. Please choose another salon.");
  }

  const start = toMinutes(entry.startTime);
  const serviceEnd = toMinutes(entry.endTime) - BUFFER_MINUTES;
  const salon = await loadSalonHours(entry.branchId);
  if (salonRefusal(salon, date, start, serviceEnd)) {
    return drop(entry, "The salon is closed at that time. Please book another slot.");
  }
  const { flow, leaves } = await getBookingFlow(barber);
  if (overlapsLeave(leaveWindowsOn(leaves, date), start, serviceEnd)) {
    return drop(entry, unavailable);
  }
  if (flow !== "TIMER") {
    return drop(entry, "The barber is off duty now. Please book another slot.");
  }

  const schedule = await barberScheduleRepository.findScheduleByDay(
    barber._id,
    DAYS_OF_WEEK[new Date(entry.bookingDate).getUTCDay()],
  );
  if (
    !schedule ||
    schedule.isWorkingDay === false ||
    start < toMinutes(schedule.startTime) ||
    start >= toMinutes(schedule.endTime) ||
    serviceEnd - toMinutes(schedule.endTime) > MAX_CLOSING_OVERSHOOT_MINUTES
  ) {
    return drop(entry, unavailable);
  }

  // A running break, or one covering the slot: keep waiting.
  const clock = getKarachiNow();
  const running = await barberBreakRepository.findActiveBreaksForProfiles(
    [barber._id],
    clock.date,
    clock.time,
  );
  const dayBreaks = await barberBreakRepository.findBreaksByDate(barber._id, date);
  if (
    running.length > 0 ||
    dayBreaks.some(
      (b) => start < toMinutes(b.endTime) && serviceEnd > toMinutes(b.startTime),
    )
  ) {
    return;
  }

  const dayStart = new Date(`${date}T00:00:00.000Z`);
  const overlapping = await bookingRepository.findOverlappingBookings({
    barberUserId: entry.barberId,
    dateStart: dayStart,
    dateEnd: new Date(dayStart.getTime() + 24 * 60 * 60 * 1000),
    startTime: entry.startTime,
    endTime: entry.endTime,
  });
  const blocking = overlapping.filter((b) =>
    isBlockingStatus(b.statusId?.name, b.holdExpiresAt),
  );
  const booked = blocking.some(
    (b) =>
      !HOLD_STATUSES.includes(b.statusId.name) &&
      b.statusId.name !== "PENDING_CUSTOMER_RESCHEDULE",
  );
  if (booked) return drop(entry, null, true);
  if (blocking.length > 0) return;

  const services = await serviceRepository.findServicesByIds(
    entry.serviceIds,
    entry.branchId,
  );
  if (services.length !== entry.serviceIds.length) {
    return drop(entry, "A selected service is no longer offered. Please book again.");
  }

  let booking;
  try {
    booking = await createFromEntry(
      entry,
      services,
      serviceEnd > toMinutes(schedule.endTime),
    );
  } catch (error) {
    if (error.code === 11000) return;
    throw error;
  }

  await queueRepository.promoteQueueEntry(entry._id, booking._id);
  await notifications.emitNewBookingRequest(booking);
  await notifications.notifyBookingRequest(booking);
  await notifications.notifyQueuePromoted(entry, booking);
};

// Call only while holding the barber's lock.
export const processBarberQueue = async (barberUserId) => {
  const entries = await queueRepository.findWaitingEntries({ barberId: barberUserId });

  for (const entry of entries) {
    try {
      await handleEntry(entry);
    } catch (error) {
      console.error("Queue promotion error:", error.message);
    }
  }
};

export const barberLockKey = (barberUserId) => `barber:${String(barberUserId)}`;

// Run after anything that frees a slot. Never fails the caller.
export const advanceQueue = async (barberUserId) => {
  try {
    await withLock(barberLockKey(barberUserId), async () => {
      await releaseExpiredHolds(barberUserId);
      await processBarberQueue(barberUserId);
    });
  } catch (error) {
    console.error("Queue error:", error.message);
  }
};

// Every timer and queue, run by the cron job.
export const runQueueCycle = async () => {
  await releaseExpiredHolds();
  const entries = await queueRepository.findWaitingEntries();
  for (const barberUserId of new Set(entries.map((e) => String(e.barberId)))) {
    await advanceQueue(barberUserId);
  }
};

// A confirmed booking ends the wait of everyone queued for that time.
export const closeQueueForBooking = async (booking) => {
  try {
    await withLock(barberLockKey(booking.barberId), async () => {
      const entries = await queueRepository.findWaitingEntries({
        barberId: booking.barberId,
        bookingDate: booking.bookingDate,
      });
      for (const entry of entries) {
        if (entry.startTime < booking.endTime && entry.endTime > booking.startTime) {
          await drop(entry, null, true);
        }
      }
    });
  } catch (error) {
    console.error("Queue error:", error.message);
  }
};
