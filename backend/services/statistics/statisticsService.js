import * as statisticsRepository from "../../repository/statisticsRepository.js";
import * as barberProfileRepository from "../../repository/barberProfileRepository.js";
import * as branchRepository from "../../repository/branchRepository.js";
import { isBranchApproved } from "../../config/branchVisibility.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const PKT_OFFSET_MS = 5 * 60 * 60 * 1000; // Asia/Karachi (UTC+5, no DST)
const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const PENDING_STATUSES = [
  "PENDING_BARBER",
  "PENDING_CUSTOMER",
  "PENDING_BARBER_APPROVAL",
  "PENDING_CUSTOMER_RESCHEDULE",
];
const BOOKING_STATUS_NAMES = [
  ...PENDING_STATUSES,
  "CONFIRMED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
  "REJECTED",
  "EXPIRED",
  "NO_SHOW",
];

const PERIOD_DAYS = { week: 7, month: 28, year: 365 };

// ---------- Helpers ----------

const verifyBranchOwnership = async (ownerId, branchId) => {
  const branch = await branchRepository.findBranchById(branchId);
  if (!branch) throw new Error("BRANCH_NOT_FOUND");
  if (String(branch.ownerId) !== String(ownerId)) {
    throw new Error("UNAUTHORIZED");
  }
  if (!isBranchApproved(branch)) throw new Error("BRANCH_NOT_APPROVED");
  return branch;
};

// "YYYY-MM-DD" for the given instant in Pakistan time.
const pktDateKey = (date) =>
  new Date(date.getTime() + PKT_OFFSET_MS).toISOString().slice(0, 10);

const keyToDate = (key) => new Date(`${key}T00:00:00+05:00`);

const getRange = (period) => {
  let days = PERIOD_DAYS[period];
  const now = new Date();
  const todayKey = pktDateKey(now);
  // The year view draws 12 calendar months, so it starts on the 1st of the month
  // 11 months back; otherwise the totals would hold visits that no bar shows.
  let startKey = pktDateKey(new Date(now.getTime() - (days - 1) * DAY_MS));
  if (period === "year") {
    const [year, month] = todayKey.split("-").map(Number);
    startKey = new Date(Date.UTC(year, month - 12, 1)).toISOString().slice(0, 10);
    days = Math.round((keyToDate(todayKey) - keyToDate(startKey)) / DAY_MS) + 1;
  }
  // Include tomorrow so next-day / pending requests are counted.
  const to = new Date(keyToDate(todayKey).getTime() + 2 * DAY_MS - 1);
  // Revenue and visits stop at today, like the bars.
  const completedTo = new Date(keyToDate(todayKey).getTime() + DAY_MS - 1);
  return { from: keyToDate(startKey), to, completedTo, startKey, days };
};

// Group the per-day rows into the bars shown in the chart.
const buildTrend = (period, dailyRows, startKey, days) => {
  const byDay = new Map(dailyRows.map((r) => [r._id, r]));
  const dayKeys = [];
  for (let i = 0; i < days; i += 1) {
    dayKeys.push(pktDateKey(new Date(keyToDate(startKey).getTime() + i * DAY_MS)));
  }

  const sum = (keys) =>
    keys.reduce(
      (acc, key) => {
        const row = byDay.get(key);
        if (row) {
          acc.revenue += row.revenue;
          acc.appointments += row.appointments;
        }
        return acc;
      },
      { revenue: 0, appointments: 0 },
    );

  if (period === "week") {
    return dayKeys.map((key) => ({
      label: WEEKDAY_NAMES[new Date(`${key}T12:00:00Z`).getUTCDay()],
      ...sum([key]),
    }));
  }

  if (period === "month") {
    const bars = [];
    for (let i = 0; i < 4; i += 1) {
      bars.push({ label: `Week ${i + 1}`, ...sum(dayKeys.slice(i * 7, i * 7 + 7)) });
    }
    return bars;
  }

  // year: last 12 calendar months, oldest first
  const [endYear, endMonth] = pktDateKey(new Date()).split("-").map(Number);
  const bars = [];
  for (let i = 11; i >= 0; i -= 1) {
    const monthIndex = endMonth - 1 - i;
    const year = endYear + Math.floor(monthIndex / 12);
    const month = ((monthIndex % 12) + 12) % 12;
    const prefix = `${year}-${String(month + 1).padStart(2, "0")}`;
    const keys = [...byDay.keys()].filter((k) => k.startsWith(prefix));
    bars.push({ label: MONTH_NAMES[month], ...sum(keys) });
  }
  return bars;
};

const formatHour = (hourString) => {
  const hour = Number(hourString);
  const suffix = hour >= 12 ? "PM" : "AM";
  const display = hour % 12 === 0 ? 12 : hour % 12;
  return `${display} ${suffix}`;
};

const buildStatistics = async ({ filter, period }) => {
  const statuses = await statisticsRepository.findBookingStatuses(
    BOOKING_STATUS_NAMES,
  );
  const nameById = new Map(statuses.map((s) => [String(s._id), s.name]));
  const completed = statuses.find((s) => s.name === "COMPLETED");

  const { from, to, completedTo, startKey, days } = getRange(period);
  const result = await statisticsRepository.aggregateBookingStatistics({
    filter,
    from,
    to,
    completedTo,
    completedStatusId: completed?._id || null,
  });

  const counts = {};
  (result?.byStatus || []).forEach((row) => {
    const name = nameById.get(String(row._id));
    if (name) counts[name] = (counts[name] || 0) + row.count;
  });
  const count = (name) => counts[name] || 0;

  const totalAppointments = Object.values(counts).reduce((a, b) => a + b, 0);
  const totals = result?.totals?.[0] || { revenue: 0, appointments: 0, customers: [] };
  const completedAppointments = totals.appointments;
  const lost =
    count("CANCELLED") + count("REJECTED") + count("NO_SHOW") + count("EXPIRED");
  const finished = completedAppointments + lost;

  return {
    period,
    from,
    to,
    summary: {
      totalAppointments,
      completedAppointments,
      cancelledAppointments: count("CANCELLED"),
      rejectedAppointments: count("REJECTED"),
      noShowAppointments: count("NO_SHOW"),
      expiredAppointments: count("EXPIRED"),
      pendingRequests: PENDING_STATUSES.reduce((a, n) => a + count(n), 0),
      upcomingAppointments: count("CONFIRMED") + count("IN_PROGRESS"),
      totalRevenue: totals.revenue,
      averageBookingValue: completedAppointments
        ? Math.round(totals.revenue / completedAppointments)
        : 0,
      uniqueCustomers: totals.customers.length,
      completionRate: finished
        ? Math.round((completedAppointments / finished) * 100)
        : 0,
    },
    revenueTrend: buildTrend(period, result?.daily || [], startKey, days),
    peakHours: (result?.hours || []).map((h) => ({
      label: formatHour(h._id),
      appointments: h.appointments,
    })),
    topServices: (result?.topServices || []).map((s) => ({
      name: s._id,
      appointments: s.appointments,
      revenue: s.revenue,
    })),
    _byBarber: result?.byBarber || [],
  };
};

const stripInternal = ({ _byBarber, ...rest }) => rest;

// ---------- Public API ----------

// Barber's own statistics (barber app).
export const getBarberStatistics = async (barberUserId, period = "week") => {
  const profile =
    await barberProfileRepository.findProfileByUserId(barberUserId);
  if (!profile) throw new Error("PROFILE_NOT_FOUND");

  const stats = await buildStatistics({
    filter: { barberId: profile.userId },
    period,
  });

  return {
    ...stripInternal(stats),
    rating: { average: profile.avgRating || 0, count: profile.ratingCount || 0 },
  };
};

// Owner viewing one barber of their salon.
export const getOwnerBarberStatistics = async (
  ownerId,
  branchId,
  barberProfileId,
  period = "week",
) => {
  const branch = await verifyBranchOwnership(ownerId, branchId);

  const barber =
    await barberProfileRepository.findBarberDetailById(barberProfileId);
  if (!barber) throw new Error("BARBER_NOT_FOUND");
  if (
    !barber.currentBranchId ||
    String(barber.currentBranchId._id) !== String(branch._id)
  ) {
    throw new Error("UNAUTHORIZED");
  }

  const stats = await buildStatistics({
    filter: { barberId: barber.userId._id, branchId: branch._id },
    period,
  });

  return {
    ...stripInternal(stats),
    branchId: String(branch._id),
    barber: { _id: barber._id, name: barber.userId?.name || "Unknown" },
    rating: { average: barber.avgRating || 0, count: barber.ratingCount || 0 },
  };
};

// Whole-salon statistics for the owner.
export const getSalonStatistics = async (ownerId, branchId, period = "week") => {
  const branch = await verifyBranchOwnership(ownerId, branchId);

  const stats = await buildStatistics({
    filter: { branchId: branch._id },
    period,
  });

  const barberIds = stats._byBarber.map((b) => b._id);
  const users = await statisticsRepository.findUserNamesByIds(barberIds);
  const nameById = new Map(users.map((u) => [String(u._id), u.name]));

  return {
    ...stripInternal(stats),
    // Lets the app confirm the reply belongs to the salon it asked about.
    branchId: String(branch._id),
    topBarbers: stats._byBarber.map((b) => ({
      id: String(b._id),
      name: nameById.get(String(b._id)) || "Unknown",
      appointments: b.appointments,
      revenue: b.revenue,
    })),
    rating: { average: branch.avgRating || 0, count: branch.ratingCount || 0 },
  };
};
