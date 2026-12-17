import mongoose from "mongoose";
import * as queueRepository from "../../repository/bookingQueueRepository.js";
import * as barberProfileRepository from "../../repository/barberProfileRepository.js";
import { MAX_QUEUE_SIZE } from "../../config/bookingRules.js";
import { getRebookInfo } from "./rebookService.js";
import { barberLockKey } from "./queuePromotionService.js";
import { withLock } from "../../utils/keyedLock.js";

const overlaps = (a, b) => a.startTime < b.endTime && a.endTime > b.startTime;

// Place in line among the entries waiting for the same time.
const positionOf = (entry, waiting) => {
  const line = waiting.filter((other) => overlaps(other, entry));
  return line.findIndex((other) => String(other._id) === String(entry._id)) + 1;
};

export const addToQueue = async ({
  barberId,
  branchId,
  customerId,
  bookingDate,
  startTime,
  endTime,
  serviceIds,
}) => {
  // 0. Guard: Block queue entry if barber is marked unavailable by owner on this date
  const barberProfile =
    await barberProfileRepository.findProfileByUserId(barberId);
  if (barberProfile?.unavailableFrom && barberProfile?.unavailableTo) {
    const dateStr = new Date(bookingDate).toISOString().slice(0, 10);
    const fromStr = new Date(barberProfile.unavailableFrom)
      .toISOString()
      .slice(0, 10);
    const toStr = new Date(barberProfile.unavailableTo)
      .toISOString()
      .slice(0, 10);

    if (dateStr >= fromStr && dateStr <= toStr) {
      throw new Error("BARBER_UNAVAILABLE_ON_DATE");
    }
  }

  const waiting = await queueRepository.findWaitingEntries({
    barberId,
    bookingDate,
  });
  const ahead = waiting.filter((e) => overlaps(e, { startTime, endTime })).length;
  if (ahead >= MAX_QUEUE_SIZE) {
    throw new Error("QUEUE_FULL");
  }

  const entry = await queueRepository.createQueueEntry({
    barberId,
    branchId,
    customerId,
    bookingDate,
    startTime,
    endTime,
    serviceIds,
    statusId: await queueRepository.findWaitingStatusId(),
    position: ahead + 1,
  });

  return {
    queued: true,
    queueId: entry._id,
    position: entry.position,
    message: `This slot is already in progress. You are #${entry.position} in the queue and we will notify you.`,
  };
};

const findOwnEntry = async (queueId, customerId) => {
  if (!mongoose.isValidObjectId(queueId)) throw new Error("INVALID_QUEUE_ID");

  const queue = await queueRepository.findQueueById(queueId);
  if (!queue) throw new Error("QUEUE_NOT_FOUND");
  if (String(queue.customerId) !== String(customerId))
    throw new Error("UNAUTHORIZED");
  return queue;
};

const describe = async (queue, status) => {
  let position = queue.position;
  if (status === "WAITING") {
    const waiting = await queueRepository.findWaitingEntries({
      barberId: queue.barberId,
      bookingDate: queue.bookingDate,
    });
    position = positionOf(queue, waiting);
  }

  return {
    queueId: queue._id,
    status,
    position,
    promotedBookingId: queue.promotedBookingId,
    notifiedAt: queue.notifiedAt,
    startTime: queue.startTime,
    bookingDate: queue.bookingDate,
    rebook: await getRebookInfo(queue),
  };
};

export const getQueueStatus = async (queueId, customerId) => {
  const queue = await findOwnEntry(queueId, customerId);
  return describe(queue, queue.statusId.name);
};

// The customer's current place in a queue, or null.
export const getMyQueueEntry = async (customerId) => {
  const [entry] = await queueRepository.findWaitingEntries({ customerId });
  return entry ? describe(entry, "WAITING") : null;
};

export const leaveQueue = async (queueId, customerId) => {
  const { barberId } = await findOwnEntry(queueId, customerId);

  // Locked so the entry cannot be promoted while it is being removed.
  return withLock(barberLockKey(barberId), async () => {
    const queue = await findOwnEntry(queueId, customerId);
    if (queue.statusId.name !== "WAITING") throw new Error("QUEUE_NOT_WAITING");

    await queueRepository.expireQueueEntry(queue._id);
    return {
      queueId: queue._id,
      message: "You left the queue.",
      rebook: await getRebookInfo(queue),
    };
  });
};
