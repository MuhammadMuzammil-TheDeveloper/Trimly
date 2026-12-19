// The one place that turns service prices and discounts into booking prices.
// Used by the quote, normal and off-peak booking creation, and queue promotion.
import * as serviceDiscountRepository from "../../repository/serviceDiscountRepository.js";
import {
  clockToMinutes,
  karachiDateString,
  karachiMinutes,
} from "../../utils/karachiTime.js";

// The highest discount that covers this service at this time of day.
// The start of a window is included, the end is not.
export const matchingPercent = (discounts, serviceId, minutes) =>
  discounts.reduce((best, d) => {
    const covers = d.appliesToAll || d.serviceIds.some((id) => String(id) === String(serviceId));
    const inWindow =
      minutes >= clockToMinutes(d.startTime) && minutes < clockToMinutes(d.endTime);
    return covers && inWindow ? Math.max(best, d.percent) : best;
  }, 0);

const discounted = (price, percent) =>
  percent > 0 ? Math.round(price * (1 - percent / 100)) : price;

// Prices the chosen services for a booking that starts at `date` `startTime`
// (Karachi). Without a date and time no discount can be matched.
export const priceServicesForSlot = async ({ branchId, services, date, startTime }) => {
  const discounts =
    date && startTime
      ? await serviceDiscountRepository.findActiveByBranchDate(branchId, date)
      : [];
  const minutes = startTime ? clockToMinutes(startTime) : null;

  const lines = services.map((service) => {
    const percent = discounts.length ? matchingPercent(discounts, service._id, minutes) : 0;
    return {
      serviceId: service._id,
      name: service.name,
      originalPrice: service.price,
      discountPercentage: percent,
      price: discounted(service.price, percent),
      durationMinutes: service.durationMinutes,
    };
  });

  const originalSubtotal = lines.reduce((sum, l) => sum + l.originalPrice, 0);
  const subtotal = lines.reduce((sum, l) => sum + l.price, 0);
  return {
    lines,
    originalSubtotal,
    serviceDiscountAmount: originalSubtotal - subtotal,
    subtotal,
  };
};

// What is discounted right now, for screens that only show a current price.
// It says nothing about the price of a future appointment.
export const effectiveDiscountNow = async (branchId, now = new Date()) => {
  const discounts = await serviceDiscountRepository.findActiveByBranchDate(
    branchId,
    karachiDateString(now),
  );
  const minutes = karachiMinutes(now);
  return (serviceId) => matchingPercent(discounts, serviceId, minutes);
};

// Sets `discountPercentage` (the discount active right now) on service objects.
export const withEffectiveDiscounts = async (services) => {
  const lookups = new Map();
  const result = [];
  for (const service of services) {
    const branchKey = String(service.branchId?._id ?? service.branchId);
    if (!lookups.has(branchKey)) lookups.set(branchKey, await effectiveDiscountNow(branchKey));
    result.push({ ...service, discountPercentage: lookups.get(branchKey)(service._id) });
  }
  return result;
};

export { discounted as priceAfterPercent };
