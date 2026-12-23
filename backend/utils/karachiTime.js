// All discount dates and times are Karachi (Asia/Karachi) wall-clock values.
const ZONE = "Asia/Karachi";

export const karachiDateString = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(now);

// Minutes since midnight in Karachi.
export const karachiMinutes = (now = new Date()) => {
  const [hours, minutes] = new Intl.DateTimeFormat("en-GB", {
    timeZone: ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(now)
    .split(":")
    .map(Number);
  return hours * 60 + minutes;
};

// "HH:mm" to minutes. "24:00" is the end of the day.
export const clockToMinutes = (time) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

// A real calendar date in YYYY-MM-DD form (2027-02-31 is not).
export const isRealDate = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
