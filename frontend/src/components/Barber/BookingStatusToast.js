import React, { useEffect, useRef } from 'react';

import { getBarberSocket } from '../../services/barberSocket';
import useBarberAppointmentsStore from '../../store/useBarberAppointmentsStore';
import useBarberStore from '../../store/useBarberStore';
import { toast } from '../../utils/toast';

const TOAST_DURATION = 6000;

const PAID_TYPES = ['BOOKING_CONFIRMED', 'BOOKING_PAID'];
const EXPIRED_TYPES = ['BOOKING_EXPIRED'];

const MESSAGES = {
  paid: ['success', 'Payment received. The booking is now confirmed.'],
  expired: ['warning', 'Payment time ran out. The booking has expired.'],
};

// Tells the barber when a customer pays (or fails to pay in time) and
// keeps the appointment lists in sync, whichever screen is open.
//
// Listens to:
//   - "booking:status-changed"  (sent next to most notices, so one change can arrive twice)
//   - "new_notification"        (BOOKING_CONFIRMED / BOOKING_PAID / BOOKING_EXPIRED)
export default function BookingStatusToast() {
  const lastShown = useRef({ key: null, at: 0 });

  useEffect(() => {
    let socket = null;
    let refreshTimer = null;

    const refreshNow = () => {
      refreshTimer = null;
      useBarberAppointmentsStore.getState().fetchAppointments?.();
      useBarberStore.getState().fetchDashboard?.();
      // The hourly timeline has its own read; a cancel or substitution changes it too.
      useBarberStore.getState().fetchDailyTimeline?.();
    };

    // Events that arrive together share one refresh.
    const refreshBookings = () => {
      if (!refreshTimer) refreshTimer = setTimeout(refreshNow, 300);
    };

    const show = (kind, bookingId) => {
      const key = `${kind}:${bookingId || ''}`;
      const now = Date.now();

      // Both events may fire for the same change
      if (lastShown.current.key === key && now - lastShown.current.at < 5000) {
        return;
      }

      lastShown.current = { key, at: now };
      const [type, message] = MESSAGES[kind];
      toast[type](message, TOAST_DURATION);
    };

    const handleStatusChanged = (payload) => {
      if (!payload) return;

      refreshBookings();

      const status = String(payload.status || '').toUpperCase();

      if (status === 'CONFIRMED') show('paid', payload.bookingId);
      if (status === 'EXPIRED') show('expired', payload.bookingId);
    };

    const handleNotification = (response) => {
      const notification = response?.data;

      if (!response?.success || !notification) return;

      const type = String(notification.type || '').toUpperCase();
      const bookingId =
        notification.bookingId ||
        notification.data?.bookingId ||
        notification.metadata?.bookingId;

      if (['RESCHEDULE_ACCEPTED', 'RESCHEDULE_EXPIRED', 'RESCHEDULE_FAILED',
          'RESCHEDULE_REJECTED', 'BOOKING_CANCELLED', 'BOOKING_ASSIGNED', 'BOOKING_REASSIGNED',
          'BOOKING_CANCELLED_BY_SALON'].includes(type)) {
        refreshBookings();
      } else if (PAID_TYPES.includes(type)) {
        refreshBookings();
        show('paid', bookingId);
      } else if (EXPIRED_TYPES.includes(type)) {
        refreshBookings();
        show('expired', bookingId);
      }
    };

    const detach = () => {
      socket?.off('booking:status-changed', handleStatusChanged);
      socket?.off('new_notification', handleNotification);
      socket = null;
    };

    // The socket may not exist yet, or may be replaced after a reconnect
    const sync = () => {
      const current = getBarberSocket();

      if (current === socket) return;

      detach();

      if (current) {
        socket = current;
        socket.on('booking:status-changed', handleStatusChanged);
        socket.on('new_notification', handleNotification);
      }
    };

    sync();
    const timer = setInterval(sync, 2000);

    return () => {
      clearInterval(timer);
      clearTimeout(refreshTimer);
      detach();
    };
  }, []);

  return null;
}
