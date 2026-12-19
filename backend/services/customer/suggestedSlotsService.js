import { getBarberAvailability } from "./availabilityService.js";
import { loadBarberHistory, slotDensity } from "./slotDensityService.js";
import { findBarberProfile } from "../../repository/barberProfileRepository.js";
import { DENSITY_STRATEGY } from "../../config/slotDensity.js";

const toMinutes = (time) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

const WEEKDAYS = [
  "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
];

const reasonFor = (density, date) => {
  const day = WEEKDAYS[new Date(`${date}T00:00:00.000Z`).getUTCDay()];
  if (density.busyWeeks === 0) {
    return `Usually free: not booked at this time on the last ${density.weeksChecked} ${day}s.`;
  }
  const word = { LOW: "Usually quiet", MEDIUM: "Moderately busy", HIGH: "Usually busy" };
  return `${word[density.level]}: booked on ${density.busyWeeks} of the last ${density.weeksChecked} ${day}s.`;
};

// The services the customer picked, as a list (the query allows one id, a
// comma separated list, or an array).
const selectedServiceIds = ({ serviceId, serviceIds }) => {
  if (Array.isArray(serviceIds)) return serviceIds.map(String);
  if (typeof serviceIds === "string" && serviceIds.trim()) {
    return serviceIds.split(",").map((id) => id.trim());
  }
  return serviceId ? [String(serviceId)] : [];
};

// Query is validated by suggestedSlotsQuerySchema.
export const getSuggestedSlots = async (barberId, query = {}) => {
  const { date, serviceId, serviceIds, preferredTime, limit = 5 } = query;

  // Free slots come from the same rules used for booking.
  const availability = await getBarberAvailability(barberId, {
    date,
    serviceId,
    serviceIds,
  });

  const barber = await findBarberProfile(barberId);
  const history = await loadBarberHistory(barber.userId);

  const distance = (slot) =>
    preferredTime
      ? Math.abs(toMinutes(slot.startTime) - toMinutes(preferredTime))
      : null;

  const suggestedSlots = (availability.availableSlots ?? [])
    .filter((slot) => slot.isAvailable !== false)
    .map((slot) => {
      const density = history.hasEnoughData
        ? slotDensity(history, date, slot)
        : null;
      return {
        startTime: slot.startTime,
        endTime: slot.endTime,
        differenceMinutes: distance(slot),
        density,
        whySuggested: density
          ? reasonFor(density, date)
          : preferredTime
            ? "Close to your preferred time."
            : "Available slot.",
      };
    })
    // Least busy first, then closest to the preferred time, then earliest.
    .sort(
      (a, b) =>
        (a.density?.share ?? 0) - (b.density?.share ?? 0) ||
        (a.differenceMinutes ?? 0) - (b.differenceMinutes ?? 0) ||
        toMinutes(a.startTime) - toMinutes(b.startTime),
    )
    .slice(0, limit);

  return {
    barberId,
    serviceId: serviceId ?? null,
    serviceIds: selectedServiceIds({ serviceId, serviceIds }),
    date,
    preferredTime: preferredTime ?? null,
    durationMinutes: availability.serviceDurationMinutes ?? null,
    strategy: history.hasEnoughData
      ? DENSITY_STRATEGY.HISTORY
      : DENSITY_STRATEGY.NO_HISTORY,
    history: {
      weeksOfData: history.weeksOfData,
      totalBookings: history.totalBookings,
    },
    totalSuggestedSlots: suggestedSlots.length,
    suggestedSlots,
    message: suggestedSlots.length
      ? "Suggested slots fetched successfully"
      : availability.message || "No available slots found for this date",
  };
};
