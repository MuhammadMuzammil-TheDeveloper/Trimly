import { useEffect } from 'react';
import * as Notifications from 'expo-notifications';

import navigationRef from '../navigation/navigationRef';
import pushNotificationService from '../services/pushNotificationService';
import useAuthStore from '../store/useAuthStore';
import useNotificationStore from '../store/useNotificationStore';

// Booking-request style pushes that a barber should review right away.
const BARBER_REQUEST_TYPES = ['BOOKING_REQUEST', 'NEW_BOOKING_REQUEST', 'BOOKING_PENDING'];

const openFromPush = (data, roles) => {
  if (!navigationRef.isReady()) return false;

  const isBarber = roles.includes('BARBER');
  const isCustomer = roles.includes('CUSTOMER');

  if (isBarber && data?.bookingId && BARBER_REQUEST_TYPES.includes(data?.type)) {
    navigationRef.navigate('Barber', {
      screen: 'BookingRequestDetails',
      params: { bookingId: data.bookingId },
    });
    return true;
  }

  // Everything else (confirmed, expired, payment updates...) opens the notification list.
  if (isBarber) {
    navigationRef.navigate('Barber', { screen: 'Notifications' });
    return true;
  }
  if (isCustomer) {
    navigationRef.navigate('Customer', { screen: 'Notifications' });
    return true;
  }
  return false;
};

// Mount once while the user is signed in.
const usePushNotificationHandler = () => {
  const roles = useAuthStore((state) => state.user?.roles) || [];
  const rolesKey = roles.join(',');

  useEffect(() => {
    const userRoles = rolesKey ? rolesKey.split(',') : [];

    // Push received while the app is open: keep the unread badge fresh.
    const receivedSub = pushNotificationService.addNotificationReceivedListener(() => {
      useNotificationStore.getState().fetchUnreadCount?.();
    });

    // User taps a push.
    const responseSub = pushNotificationService.addNotificationResponseListener((response) => {
      const data = response?.notification?.request?.content?.data;
      openFromPush(data, userRoles);
      useNotificationStore.getState().fetchUnreadCount?.();
    });

    // App was opened from a push while it was closed.
    Notifications.getLastNotificationResponseAsync?.()
      .then((response) => {
        if (response) {
          // Give the navigator a moment to mount after a cold start.
          setTimeout(
            () => openFromPush(response.notification?.request?.content?.data, userRoles),
            800
          );
        }
      })
      .catch(() => {});

    return () => {
      receivedSub?.remove?.();
      responseSub?.remove?.();
    };
  }, [rolesKey]);
};

export default usePushNotificationHandler;
