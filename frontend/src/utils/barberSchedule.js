export const isOverdue = (item, now = Date.now()) =>
  item?.status === 'CONFIRMED' && new Date(item.startTime).getTime() < now;

const EXCLUDED_FROM_UPCOMING = ['COMPLETED', 'CANCELLED', 'REJECTED', 'PENDING_BARBER', 'PENDING_CUSTOMER', 'EXPIRED', 'PENDING'];

const byStart = (a, b) => new Date(a.startTime) - new Date(b.startTime);

export const chronological = rows => [...rows].sort(byStart);

export function appointmentTabs(rows) {
  return {
    upcoming: rows.filter(row => !EXCLUDED_FROM_UPCOMING.includes(row.status)).sort(byStart),
    completed: rows.filter(row => row.status === 'COMPLETED').sort((a, b) => byStart(b, a)),
  };
}

export function appointmentAction(status) {
  switch (status) {
    case 'PENDING_BARBER':
    case 'PENDING':
    case 'PENDING_BARBER_APPROVAL':
      return 'review';
    case 'CONFIRMED': return 'start';
    case 'IN_PROGRESS': return 'continue';
    default: return null;
  }
}

// Booking statuses that mean a customer has taken the slot
const TAKEN = ['BOOKED', 'PENDING', 'PENDING_BARBER_APPROVAL', 'ACCEPTED', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED', 'HELD', 'RESERVED'];

export function slotKind(slot) {
  const status = String(slot.status).toUpperCase();
  if (TAKEN.includes(status) || slot.bookingId || slot.booking) return 'BOOKED';
  return status === 'AVAILABLE' ? 'AVAILABLE' : 'OTHER';
}

export function breakState(activeBreak, dailyTimeline, nowHM) {
  const onBreak = !!activeBreak && activeBreak.startTime <= nowHM && activeBreak.endTime > nowHM;
  return { onBreak, canBreak: !!dailyTimeline?.isWorkingDay || onBreak };
}

export function secondsLeft(expiresAt, now) {
  return Math.max(0, Math.ceil((new Date(expiresAt) - now) / 1000)) || 0;
}

export const getServicesText = (item) => {
  // Supports the backend's services array.
  if (Array.isArray(item.services) && item.services.length > 0) {
    return item.services
      .map((service) => service.name)
      .filter(Boolean)
      .join(', ');
  }

  // Supports the older single-service response.
  if (item.service?.name) {
    return item.service.name;
  }

  return 'Service';
};

export const getDuration = (item) => {
  if (item.durationMinutes) return item.durationMinutes;

  if (Array.isArray(item.services)) {
    return item.services.reduce(
      (total, service) => total + Number(service.durationMinutes || 0),
      0
    ) || 30;
  }

  return 30;
};
