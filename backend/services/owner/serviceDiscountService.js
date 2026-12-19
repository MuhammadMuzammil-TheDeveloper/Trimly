// Date and time specific service discounts, created by the owner or by
// accepting a suggestion. All times are Karachi; a window includes its start
// and excludes its end.
import * as serviceDiscountRepository from "../../repository/serviceDiscountRepository.js";
import * as serviceRepository from "../../repository/serviceRepository.js";
import { verifyBranchOwnership } from "./ownerSalonBarberService.js";
import {
  clockToMinutes,
  isRealDate,
  karachiDateString,
  karachiMinutes,
} from "../../utils/karachiTime.js";

export const WHOLE_DAY = { startTime: "00:00", endTime: "24:00" };

const fail = (code, humanMessage) => {
  const error = new Error(code);
  error.humanMessage = humanMessage;
  return error;
};

// UPCOMING, ACTIVE, EXPIRED or CANCELLED, as of now (Karachi).
export const lifecycleOf = (discount, now = new Date()) => {
  if (discount.status === "CANCELLED") return "CANCELLED";
  const today = karachiDateString(now);
  if (discount.date > today) return "UPCOMING";
  if (discount.date < today) return "EXPIRED";
  const minutes = karachiMinutes(now);
  if (minutes < clockToMinutes(discount.startTime)) return "UPCOMING";
  if (minutes >= clockToMinutes(discount.endTime)) return "EXPIRED";
  return "ACTIVE";
};

// Checks a date and window and fills in the whole-day default.
export const normalizeWindow = ({ date, startTime, endTime }, now = new Date()) => {
  if (!isRealDate(date)) throw fail("DISCOUNT_INVALID_DATE", "The date is not a valid date");
  const window = {
    startTime: startTime ?? WHOLE_DAY.startTime,
    endTime: endTime ?? WHOLE_DAY.endTime,
  };
  if (clockToMinutes(window.startTime) >= clockToMinutes(window.endTime)) {
    throw fail("INVALID_TIME_WINDOW", "The end time must be after the start time");
  }
  const today = karachiDateString(now);
  if (
    date < today ||
    (date === today && clockToMinutes(window.endTime) <= karachiMinutes(now))
  ) {
    throw fail("DISCOUNT_IN_PAST", "A discount cannot be for a time that has already passed");
  }
  return window;
};

// Saves one discount. The caller has already checked the owner and the services.
export const createDiscountRecord = async ({
  branchId,
  serviceIds,
  date,
  startTime,
  endTime,
  percent,
  source,
  suggestionId = null,
  createdBy = null,
}) => {
  const window = normalizeWindow({ date, startTime, endTime });
  return serviceDiscountRepository.createDiscount({
    branchId,
    appliesToAll: !serviceIds?.length,
    serviceIds: serviceIds ?? [],
    date,
    ...window,
    percent,
    source,
    suggestionId,
    createdBy,
  });
};

const toView = (discount, servicesById, now) => ({
  discountId: discount._id,
  branchId: discount.branchId,
  source: discount.source,
  suggestionId: discount.suggestionId ?? null,
  appliesToAllServices: discount.appliesToAll,
  services: discount.appliesToAll
    ? []
    : discount.serviceIds.map((id) => ({
        serviceId: id,
        name: servicesById.get(String(id)) ?? null,
      })),
  date: discount.date,
  startTime: discount.startTime,
  endTime: discount.endTime,
  discountPercentage: discount.percent,
  status: lifecycleOf(discount, now),
  createdAt: discount.createdAt,
  cancelledAt: discount.cancelledAt ?? null,
});

const serviceNames = async (branchId) => {
  const services = await serviceRepository.findServicesByBranchId(branchId);
  return new Map(services.map((s) => [String(s._id), s.name]));
};

export const createManualDiscount = async (
  ownerId,
  { branchId, serviceIds, date, startTime, endTime, discountPercentage },
) => {
  const branch = await verifyBranchOwnership(ownerId, branchId);

  if (serviceIds?.length) {
    const found = await serviceRepository.findServicesByIds(serviceIds, branch._id);
    if (found.length !== serviceIds.length) throw new Error("INVALID_SERVICE");
  }

  const discount = await createDiscountRecord({
    branchId: branch._id,
    serviceIds,
    date,
    startTime,
    endTime,
    percent: discountPercentage,
    source: "MANUAL",
    createdBy: ownerId,
  });
  return toView(discount, await serviceNames(branch._id), new Date());
};

export const listServiceDiscounts = async (ownerId, branchId, query = {}) => {
  const branch = await verifyBranchOwnership(ownerId, branchId);
  const { status, source, page = 1, limit = 20 } = query;
  const now = new Date();

  const names = await serviceNames(branch._id);
  const all = (await serviceDiscountRepository.findByBranch(branch._id))
    .filter((d) => !source || d.source === source)
    .map((d) => toView(d, names, now))
    .filter((d) => !status || d.status === status);

  const start = (page - 1) * limit;
  return {
    branchId: branch._id,
    total: all.length,
    page,
    limit,
    totalPages: Math.ceil(all.length / limit),
    discounts: all.slice(start, start + limit),
  };
};

// Cancelling stops the discount for bookings made from now on. Bookings that
// already exist keep the price they were given.
export const cancelServiceDiscount = async (ownerId, discountId, branchId) => {
  const branch = await verifyBranchOwnership(ownerId, branchId);
  const discount = await serviceDiscountRepository.findByIdAndBranch(discountId, branch._id);
  if (!discount) throw new Error("DISCOUNT_NOT_FOUND");
  if (discount.status === "CANCELLED") throw new Error("DISCOUNT_ALREADY_CANCELLED");
  if (lifecycleOf(discount) === "EXPIRED") throw new Error("DISCOUNT_EXPIRED");

  const cancelled = await serviceDiscountRepository.cancelActiveDiscount(discount._id, branch._id);
  if (!cancelled) throw new Error("DISCOUNT_ALREADY_CANCELLED");
  return toView(cancelled, await serviceNames(branch._id), new Date());
};
