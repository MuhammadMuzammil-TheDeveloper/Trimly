// Shared checks for a list of weekly schedule days (owner set, owner edit and
// the barber's change request).
const toMinutes = (time) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

export const scheduleDaysRule = (days, helpers) => {
  const seen = new Set();
  for (const day of days) {
    if (seen.has(day.dayOfWeek)) {
      return helpers.message(`${day.dayOfWeek} is listed more than once`);
    }
    seen.add(day.dayOfWeek);

    if (day.isWorkingDay && toMinutes(day.startTime) >= toMinutes(day.endTime)) {
      return helpers.message(`${day.dayOfWeek}: end time must be after start time`);
    }

    // The slot list cannot be built from a break outside the working day.
    if (day.isWorkingDay && (day.breakStart || day.breakEnd)) {
      if (!day.breakStart || !day.breakEnd) {
        return helpers.message(`${day.dayOfWeek}: a break needs a start and an end time`);
      }
      const from = toMinutes(day.breakStart);
      const to = toMinutes(day.breakEnd);
      if (from >= to || from < toMinutes(day.startTime) || to > toMinutes(day.endTime)) {
        return helpers.message(`${day.dayOfWeek}: the break must be inside working hours`);
      }
    }
  }
  return days;
};
