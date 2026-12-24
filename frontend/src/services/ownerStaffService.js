import api from './api';
import useAuthStore from '../store/useAuthStore';
import useOwnerSalonStore, { activeSalonId } from '../store/useOwnerSalonStore';
import { accountOf, idOf, karachiDate } from '../utils/bookingUtils';
import { isOperatingSalon } from '../utils/salonApplication';

const valid = id => typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id);
const check = (ok, message = 'Unexpected staff response. Refresh and try again.') => {
  if (!ok) throw new Error(message);
};
const pathId = id => {
  check(valid(id), 'This record is unavailable.');
  return id;
};

export function currentStaffScope(scope) {
  const auth = useAuthStore.getState();
  return Boolean(scope?.ownerId && auth.token && accountOf(auth) === scope.ownerId &&
    valid(scope.branchId) && activeSalonId(useOwnerSalonStore.getState()) === scope.branchId);
}

export function localBarberPhone(input) {
  const phone = String(input ?? '').replace(/\s+/g, '').replace(/^\+923/, '03');
  check(/^03\d{9}$/.test(phone), 'Enter 03XXXXXXXXX or +923XXXXXXXXX.');
  return phone;
}

export function staffDate(value, withTime = false) {
  if (!value || Number.isNaN(Date.parse(value))) return 'Date unavailable';
  return new Date(value).toLocaleString('en-GB', {
    timeZone: 'Asia/Karachi', day: 'numeric', month: 'short', year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

function reasonText(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  check(text.length >= 3 && text.length <= 500, 'Enter a reason of 3 to 500 characters.');
  return text;
}

// Bind every request to the owner and salon that opened the UI. Never silently
// borrow a newly selected branch when a confirmation is still on screen.
async function request(scope, method, path, fields, verify) {
  check(currentStaffScope(scope), 'Return to Staff and choose your salon again.');
  const config = { headers: { Authorization: 'Bearer ' + useAuthStore.getState().token } };
  const args = { ...fields, branchId: scope.branchId };
  const url = '/api/owner/' + path;
  const writing = method !== 'get';
  try {
    const response = writing ? await api[method](url, args, config)
      : await api.get(url, { ...config, params: args });
    check(currentStaffScope(scope), 'Salon or account changed.');
    const body = response?.data;
    check(body?.success === true && body.data && verify(body.data));
    return body.data;
  } catch (error) {
    const status = error?.response?.status;
    if (writing && (!status || status >= 500 || status === 408 || (status === 409 && !error.response.data?.error?.code))) {
      throw Object.assign(new Error('Change unconfirmed. Go back and refresh before trying again.'), { uncertain: true });
    }
    throw error;
  }
}

const sameTime = (a, b) => a.bookingId === b.bookingId && a.bookingDate === b.bookingDate &&
  a.startTime === b.startTime && a.endTime === b.endTime;

const validUpcoming = row => Array.isArray(row?.bookings) && row.count === row.bookings.length &&
  row.bookings.every(b => valid(b?.bookingId) && Number.isFinite(Date.parse(b.bookingDate)) && b.startTime && b.endTime &&
    ['CONFIRMED', 'PENDING_BARBER_APPROVAL'].includes(b.status));

// The owner schedule routes accept branchId in the body (create with POST, edit with PUT).
export const scheduleEditing = true;

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const WEEK = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
const clockMinutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const dayName = day => day.charAt(0) + day.slice(1).toLowerCase();

// Checks a weekly schedule before anything is sent and returns the rows to send. Saved days and times
// are kept as they are; no day is switched on, and a day off needs no real hours (the server still
// requires the fields, so a placeholder is sent for it).
export function scheduleRows(schedule) {
  check(Array.isArray(schedule) && schedule.length > 0 && schedule.length <= WEEK.length,
    'Add at least one day to the schedule.');
  const seen = new Set();
  return schedule.map(day => {
    const name = day?.dayOfWeek;
    check(WEEK.includes(name), 'The schedule has an unknown day.');
    check(!seen.has(name), dayName(name) + ' is listed more than once.');
    seen.add(name);
    check(typeof day.isWorkingDay === 'boolean', dayName(name) + ': choose working day or day off.');
    if (!day.isWorkingDay) {
      return { dayOfWeek: name, isWorkingDay: false, startTime: CLOCK.test(day.startTime) ? day.startTime : '09:00',
        endTime: CLOCK.test(day.endTime) ? day.endTime : '18:00', breakStart: null, breakEnd: null };
    }
    check(CLOCK.test(day.startTime) && CLOCK.test(day.endTime), dayName(name) + ': enter valid start and end times (HH:mm).');
    check(clockMinutes(day.startTime) < clockMinutes(day.endTime), dayName(name) + ': end time must be after start time.');
    const breakStart = day.breakStart || null;
    const breakEnd = day.breakEnd || null;
    if (breakStart || breakEnd) {
      check(breakStart && breakEnd, dayName(name) + ': enter both break times or leave both empty.');
      check(CLOCK.test(breakStart) && CLOCK.test(breakEnd), dayName(name) + ': enter valid break times (HH:mm).');
      check(clockMinutes(breakStart) < clockMinutes(breakEnd) && clockMinutes(breakStart) >= clockMinutes(day.startTime) &&
        clockMinutes(breakEnd) <= clockMinutes(day.endTime), dayName(name) + ': the break must fall within working hours.');
    }
    return { dayOfWeek: name, isWorkingDay: true, startTime: day.startTime, endTime: day.endTime, breakStart, breakEnd };
  });
}

const realDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
const dayOf = value => (typeof value === 'string' ? value.slice(0, 10) : '');

// Owner leave for a barber: real dates in Karachi time, today allowed, never in the past or reversed.
export function unavailabilityInput({ from, to, reason }, now = Date.now()) {
  const start = String(from ?? '').trim();
  const end = String(to ?? '').trim();
  const text = String(reason ?? '').trim();
  check(realDay(start) && realDay(end), 'Enter real dates as YYYY-MM-DD.');
  check(start >= karachiDate(now), 'The first day cannot be in the past.');
  check(end >= start, 'The last day cannot be before the first day.');
  check(text.length >= 3 && text.length <= 300, 'Enter a reason of 3 to 300 characters.');
  return { unavailableFrom: start, unavailableTo: end, reason: text };
}

const ownerStaffService = {
  // Which of the owner's salons still lists this booking as needing a substitute. A notice
  // names only the booking, so each operating salon is asked in turn. Null means every salon
  // answered and none lists it; anything less is an error. The search belongs to the session
  // that started it: a refreshed token may continue, a logout or account change may not.
  // A notice may also name the salon. It is tried first, and only when it is one of the owner's own
  // approved salons; otherwise (or for an older notice with no salon) every salon is asked in turn.
  async locateSubstitute(bookingId, stillOpen = () => true, preferredBranchId = null) {
    pathId(bookingId);
    const owner = accountOf(useAuthStore.getState());
    const signedIn = (state = useAuthStore.getState()) => Boolean(owner && state.isAuthenticated &&
      state.token && accountOf(state) === owner && state.user?.roles?.includes('SALON_OWNER'));
    let ended = !signedIn();
    const stopWatching = useAuthStore.subscribe?.(state => { if (!signedIn(state)) ended = true; });
    const proceed = () => {
      check(!ended && signedIn(), 'Account changed.');
      check(stillOpen(), 'This search was replaced.');
    };
    const loadSalons = async () => {
      await useOwnerSalonStore.getState().load();
      proceed();
    };
    const permitted = () => {
      const list = useOwnerSalonStore.getState();
      check(list.loaded, list.error || 'Your salons could not be loaded.');
      return list.salons.filter(row => valid(idOf(row)) && (!row.approvalStatus || isOperatingSalon(row))).map(idOf);
    };
    const answered = new Set();
    const failed = new Map();
    // Only a salon the owner really operates may narrow the search.
    const candidates = () => {
      const all = permitted();
      return valid(preferredBranchId) && all.includes(preferredBranchId) ? [preferredBranchId] : all;
    };
    const search = async () => {
      for (const branchId of candidates()) {
        if (answered.has(branchId) || failed.has(branchId)) continue;
        proceed();
        try {
          const response = await api.get('/api/owner/bookings/needs-substitute', {
            headers: { Authorization: 'Bearer ' + useAuthStore.getState().token }, params: { branchId },
          });
          proceed();
          check(response?.data?.success === true && validUpcoming(response.data.data));
          answered.add(branchId);
          if (response.data.data.bookings.some(row => row.bookingId === bookingId)) return branchId;
        } catch (error) {
          proceed();
          // Offline: the other salons would only time out as well.
          if (error?.isAxiosError && !error.response) throw error;
          // A salon that is not approved has no substitutions, so this is an answer, not a failure.
          if (error?.response?.status === 403 && error.response.data?.error?.code === 'BRANCH_NOT_APPROVED') {
            answered.add(branchId);
            continue;
          }
          failed.set(branchId, error);
        }
      }
      return null;
    };
    try {
      proceed();
      const preloaded = useOwnerSalonStore.getState().loaded;
      if (!preloaded) await loadSalons();
      let found = await search();
      // The list in memory may predate a newly approved or removed salon.
      if (!found && preloaded) {
        await loadSalons();
        found = await search();
      }
      if (found) return found;
      const unanswered = candidates().find(branchId => failed.has(branchId));
      if (unanswered) throw failed.get(unanswered);
      return null;
    } finally {
      stopWatching?.();
    }
  },

  // First schedule: POST saves it at once and answers with the saved rows. A change to a saved schedule:
  // PUT records it to start on effectiveDate, so the answer is a date, not new rows.
  saveSchedule(scope, profileId, schedule, existing) {
    check(scheduleEditing, 'Schedule editing is unavailable.');
    const rows = scheduleRows(schedule);
    return request(scope, existing ? 'put' : 'post', 'barbers/' + pathId(profileId) + '/schedule', { schedule: rows },
      result => existing
        ? result.barberProfileId === profileId && Number.isFinite(Date.parse(result.effectiveDate)) &&
          result.totalDays === rows.length
        : Array.isArray(result) && result.length === rows.length &&
          rows.every(row => result.some(saved => saved?.dayOfWeek === row.dayOfWeek)));
  },

  // Only the owner switches a barber on or off for bookings.
  setAvailability(scope, profileId, isAvailable) {
    check(typeof isAvailable === 'boolean', 'Choose on or off.');
    return request(scope, 'patch', 'barbers/' + pathId(profileId) + '/availability', { isAvailable },
      result => result.barberProfileId === profileId && result.isAvailable === isAvailable);
  },

  // The owner marks a barber away for a date range. The answer says how many bookings that affects.
  setUnavailability(scope, profileId, input) {
    const body = unavailabilityInput(input);
    return request(scope, 'patch', 'barbers/' + pathId(profileId) + '/unavailability', { isUnavailable: true, ...body },
      result => result.barberProfile?._id === profileId && dayOf(result.barberProfile.unavailableFrom) === body.unavailableFrom &&
        dayOf(result.barberProfile.unavailableTo) === body.unavailableTo &&
        Number.isInteger(result.affectedBookingsCount) && result.affectedBookingsCount >= 0);
  },

  clearUnavailability(scope, profileId) {
    return request(scope, 'patch', 'barbers/' + pathId(profileId) + '/unavailability', { isUnavailable: false },
      result => result.barberProfile?._id === profileId && !result.barberProfile.unavailableFrom &&
        !result.barberProfile.unavailableTo);
  },

  async getBarbers(scope, page = 1, search = '') {
    // The current repository passes search straight to Mongo's regex filter.
    const literal = search.trim().replace(/[.*+?^$()|[\]\\]/g, '\\$&');
    check(literal.length <= 100, 'Shorten your search.');
    const result = await request(scope, 'get', 'barbers', { page, limit: 10, search: literal },
      row => Array.isArray(row.barbers) && row.barbers.every(b => valid(b?._id)) &&
        Number(row.page) === page && Number.isInteger(row.total) && row.total >= 0 &&
        Number.isInteger(row.totalPages) && row.totalPages >= 0);
    const lastPage = Math.max(1, result.totalPages);
    return { ...result, page, totalPages: lastPage };
  },

  getBarberDetails(scope, profileId) {
    return request(scope, 'get', 'barbers/' + pathId(profileId), {},
      row => row._id === profileId && idOf(row.branch) === scope.branchId && Array.isArray(row.schedule));
  },

  getBarberSchedule(scope, profileId) {
    return request(scope, 'get', 'barbers/' + pathId(profileId) + '/schedule', {}, Array.isArray);
  },

  addBarber(scope, phone) {
    return request(scope, 'post', 'barbers/add', { phoneNumber: localBarberPhone(phone) },
      row => valid(row._id) && idOf(row.currentBranchId) === scope.branchId);
  },

  removeBarber(scope, profileId, reason) {
    return request(scope, 'patch', 'barbers/' + pathId(profileId) + '/remove', { reason: reasonText(reason) },
      row => row._id === profileId && row.currentBranchId === null);
  },

  // Phase 11 filters by branch in the database. The older full-history
  // endpoint currently queries by barber alone, including past employers.
  async upcoming(scope, profileId) {
    const params = profileId == null ? {} : { barberProfileId: pathId(profileId) };
    const result = await request(scope, 'get', 'bookings/needs-substitute', params,
      validUpcoming);
    return result.bookings.map(b => ({
      bookingId: b.bookingId, status: b.status, bookingDate: b.bookingDate, startTime: b.startTime,
      endTime: b.endTime, depositAmount: b.depositAmount, customerName: b.customer?.name,
      barberName: b.barber?.name, barberId: idOf(b.barber), autoCancelAt: b.autoCancelAt,
      issue: b.reason === 'BARBER_LEFT_SALON' ? 'Barber left the salon' :
        b.reason === 'BARBER_UNAVAILABLE' ? 'Barber unavailable' : '',
      services: (b.services || []).map(s => s.name).filter(Boolean).join(', '),
    }));
  },

  async options(scope, booking) {
    const result = await request(scope, 'get', 'bookings/' + pathId(booking.bookingId) + '/substitute-options', {},
      row => row.booking && sameTime(row.booking, booking) &&
        idOf(row.booking.currentBarberId) === booking.barberId &&
        Array.isArray(row.options) && row.options.every(o => valid(o?.barberProfileId) && valid(o.barberUserId)));
    return result.options;
  },

  async resolve(scope, booking, option, reason, stillOpen = () => true) {
    const bookingId = pathId(booking.bookingId);
    const explanation = reasonText(reason);
    const cancel = option === null;
    check(cancel || (option?.available === true && valid(option.barberProfileId) &&
      valid(option.barberUserId) && option.barberUserId !== booking.barberId), 'Choose an available barber.');
    check(Number.isFinite(booking.depositAmount) && booking.depositAmount >= 0, 'Refresh the booking first.');
    // Re-read the current assignment after the owner confirms. The API has
    // no revision token. The server still makes the final availability check.
    const options = await ownerStaffService.options(scope, booking);
    check(stillOpen(), 'Return to Staff and refresh.');
    if (cancel) {
      return request(scope, 'patch', 'bookings/' + bookingId + '/cancel', { reason: explanation },
        row => row.bookingId === bookingId && row.status === 'CANCELLED' &&
          row.refundedAmount === booking.depositAmount);
    }
    check(options.some(o => o.available === true && o.barberProfileId === option.barberProfileId &&
      o.barberUserId === option.barberUserId), 'Availability changed. Refresh and choose again.');
    return request(scope, 'patch', 'bookings/substitute',
      { bookingId, substituteBarberProfileId: option.barberProfileId, reason: explanation },
      row => row.booking?.status === 'CONFIRMED' && sameTime(row.booking, booking) &&
        idOf(row.booking.previousBarberId) === booking.barberId &&
        row.booking.barber?.barberProfileId === option.barberProfileId &&
        idOf(row.booking.barber.barberUserId) === option.barberUserId);
  },
};

export default ownerStaffService;
