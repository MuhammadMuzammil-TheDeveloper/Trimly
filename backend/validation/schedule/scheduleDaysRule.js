// Shared checks for a list of weekly schedule days (owner set, owner edit and
// the barber's change request). Break times are not checked here.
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
  }
  return days;
};
