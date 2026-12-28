import { request } from './apiRequest';

// Queue promotions and inbox notices use the same inner-data response.
// The caller checks the current session before using the result.
const bookingPath = id => 'bookings/' + encodeURIComponent(id);

export const readQueueEntry = (token, id) =>
  request(token, 'GET', 'bookings/queue/' + encodeURIComponent(id));

export const readAppointment = (token, id) =>
  request(token, 'GET', bookingPath(id));

export const readAppointmentCode = (token, id) =>
  request(token, 'GET', bookingPath(id) + '/appointment-code');
