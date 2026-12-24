
import React, { useEffect, useState } from 'react';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { NavigationContainer } from '@react-navigation/native';
import navigationRef from './navigationRef';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import { getBarberSocket } from '../services/barberSocket';

import LoginScreen from '../screens/Auth/LoginScreen';
import SplashScreen from '../screens/Auth/SplashScreen';
import RegistrationScreen from '../screens/Auth/RegistrationScreen';
import VerificationScreen from '../screens/Auth/VerificationScreen';
import ForgotPasswordScreen from '../screens/Auth/ForgotPasswordScreen';
import ResetPasswordScreen from '../screens/Auth/ResetPasswordScreen';

import CustomerTabNavigator from './CustomerTabNavigator';
import BarberTabNavigator from './BarberTabNavigator';
import OwnerArea from './OwnerArea';

import useAuthStore from '../store/useAuthStore';
import useNotificationStore from '../store/useNotificationStore';
import useOwnerSalonStore from '../store/useOwnerSalonStore';
import usePushNotificationHandler from '../hooks/usePushNotificationHandler';
import { homeFor } from '../utils/roleMode';
import { readMode } from '../services/roleMode';

import PaymentScreen from '../screens/Customer/Bookings/PaymentScreen';
import BookingConfirmationScreen from '../screens/Customer/Bookings/BookingConfirmationScreen';

const Stack = createNativeStackNavigator();

// Opens the Reset Password screen from the emailed link: trimly://reset-password?token=...
const linking = {
  prefixes: ['trimly://'],
  config: { screens: { ResetPassword: 'reset-password' } },
};

const RootNavigator = () => {
  const {
    isAuthenticated,
    isInitializing,
    restoreSession,
    user,
  } = useAuthStore();

  const fetchUnreadCount = useNotificationStore(
    (state) => state.fetchUnreadCount
  );

  useEffect(() => {
    restoreSession();
  }, [restoreSession]);

  // Handle push taps / foreground pushes (booking, expiry, payment updates)
  usePushNotificationHandler(useOwnerSalonStore((state) => state.errorKind === 'denied'));

  // Fetch unread notifications
  useEffect(() => {
    if (isAuthenticated) {
      fetchUnreadCount();
    }
  }, [isAuthenticated, fetchUnreadCount]);

  // Listen for real-time notifications
  useEffect(() => {
    if (!isAuthenticated) return;

    const socket = getBarberSocket();

    if (!socket) {
      console.log('Notification socket not available.');
      return;
    }

    const handleNewNotification = (response) => {
      if (!response?.success || !response?.data) return;

      useNotificationStore
        .getState()
        .addNotification(response.data);
    };

    socket.on('new_notification', handleNewNotification);

    return () => {
      socket.off('new_notification', handleNewNotification);
    };
  }, [isAuthenticated, user?._id, user?.id]);

  // An owner who is also a barber opens on the side they last chose. Read once per account.
  const account = user?._id || user?.id;
  const ownerAccount = isAuthenticated && user?.roles?.includes('SALON_OWNER') ? account : null;
  const [saved, setSaved] = useState({ account: null, mode: null });

  useEffect(() => {
    if (!ownerAccount) return undefined;
    let active = true;
    readMode(ownerAccount).then((mode) => {
      if (active) setSaved({ account: ownerAccount, mode });
    });
    return () => {
      active = false;
    };
  }, [ownerAccount]);

  if (isInitializing || (ownerAccount && saved.account !== ownerAccount)) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#C18D4E" />
      </View>
    );
  }

  const homeScreen = homeFor(user?.roles, saved.account === account ? saved.mode : null);

  return (
    <NavigationContainer ref={navigationRef} linking={linking}>
      <Stack.Navigator
        key={isAuthenticated ? 'authenticated' : 'guest'}
        initialRouteName={isAuthenticated ? homeScreen : 'Splash'}
        screenOptions={{ headerShown: false }}
      >
        {!isAuthenticated ? (
          <>
            <Stack.Screen name="Splash" component={SplashScreen} />
            <Stack.Screen name="Registration" component={RegistrationScreen} />
            <Stack.Screen name="Verification" component={VerificationScreen} />
            <Stack.Screen name="Login" component={LoginScreen} />
            <Stack.Screen name="ForgotPassword" component={ForgotPasswordScreen} />
            <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />
          </>
        ) : (
          <>
            <Stack.Screen name="Customer" component={CustomerTabNavigator} />

            <Stack.Screen name="Payment" component={PaymentScreen} />

            <Stack.Screen
              name="BookingConfirmation"
              component={BookingConfirmationScreen}
            />

            <Stack.Screen name="Barber" component={BarberTabNavigator} />

            <Stack.Screen name="Owner" component={OwnerArea} />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
};

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F5F2ED',
  },
});

export default RootNavigator;
