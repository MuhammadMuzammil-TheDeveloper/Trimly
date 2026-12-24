import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import ChatStackNavigator from './ChatStackNavigator';
import BarberProfileScreen from '../screens/Barber/BarberProfileScreen';
import BarberDashboardScreen from '../screens/Barber/BarberDashboardScreen';
import BarberAppointmentsScreen from '../screens/Barber/BarberAppointmentsScreen';
import AppointmentDetailsScreen from '../screens/Barber/AppointmentDetailsScreen';
import BookingRequestDetailsScreen from '../screens/Barber/BookingRequestDetailsScreen';
import BarberScheduleScreen from '../screens/Barber/BarberScheduleScreen';
import UpdatePasswordScreen from '../screens/Auth/UpdatePasswordScreen';
import BarberReviewsScreen from '../screens/Barber/BarberReviewsScreen';
import StatisticsScreen from '../screens/shared/statistics/StatisticsScreen';
import NotificationsScreen from '../screens/shared/notifications/NotificationsScreen';

import Colors from '../constants/Colors';
import useUnreadChats, { inboxOptions } from '../hooks/useUnreadChats';
import useActiveIncomingRequest from '../hooks/useActiveIncomingRequest';
import useBarberIncomingRequests from '../hooks/useBarberIncomingRequests';
import IncomingRequestBanner from '../components/Barber/IncomingRequestBanner';
import BookingStatusToast from '../components/Barber/BookingStatusToast';
import LeaveModal from '../components/Barber/LeaveModal';
import EditCustomerProfileScreen from '../screens/Customer/Profile/EditCustomerProfileScreen';
import BarberEditAboutScreen from '../screens/Barber/BarberEditAboutScreen';
import { getFocusedRouteNameFromRoute } from '@react-navigation/native';
import ServiceInProgressScreen from '../screens/Barber/ServiceInProgressScreen';
import { SalonGateContext, withSalonGate } from '../components/Barber/SalonGate';
import useBarberStore from '../store/useBarberStore';
import { getLanguage, onLanguageChange, t } from '../utils/barberText';
import { loadLanguage } from '../services/language';

// Screens that need a salon show a "waiting for salon" message instead.
const GatedDashboard = withSalonGate(BarberDashboardScreen);
const GatedSchedule = withSalonGate(BarberScheduleScreen);

const Tab = createBottomTabNavigator();
const ProfileStack = createNativeStackNavigator();
const AppointmentStack = createNativeStackNavigator();
const RootStack = createNativeStackNavigator();

// Short labels so nothing gets cut with five tabs.
// Route names stay the same, so navigation is not affected.
const TABS = {
  Dashboard: { label: 'Home', icon: 'grid' },
  Appointments: { label: 'Bookings', icon: 'calendar' },
  Schedule: { label: 'Schedule', icon: 'time' },
  Profile: { label: 'Profile', icon: 'person' },
  Inbox: { label: 'Inbox', icon: 'chatbubble' },
};

const GatedAppointments = withSalonGate(BarberAppointmentsScreen);

// Profile Stack
const BarberProfileStackNavigator = () => (
  <ProfileStack.Navigator screenOptions={{ headerShown: false }}>
    <ProfileStack.Screen name="BarberProfile" component={BarberProfileScreen} />
    <ProfileStack.Screen name="EditCustomerProfile" component={EditCustomerProfileScreen} />
    <ProfileStack.Screen name="BarberEditAbout" component={BarberEditAboutScreen} />
    <ProfileStack.Screen name="UpdatePassword" component={UpdatePasswordScreen} />
  </ProfileStack.Navigator>
);

// Appointments Stack
const BarberAppointmentsStackNavigator = () => (
  <AppointmentStack.Navigator screenOptions={{ headerShown: false }}>
    <AppointmentStack.Screen name="BarberAppointments" component={GatedAppointments} />
    <AppointmentStack.Screen name="AppointmentDetails" component={AppointmentDetailsScreen} />
    <AppointmentStack.Screen name="ServiceInProgress" component={ServiceInProgressScreen} />
  </AppointmentStack.Navigator>
);

// Bottom Tab Navigator
const BarberTabNavigator = () => {
  const insets = useSafeAreaInsets();
  const unread = useUnreadChats();
  const { request: pendingRequest } = useActiveIncomingRequest();

  return (
    <Tab.Navigator
      initialRouteName="Dashboard"
      screenOptions={({ route }) => {
        const focusedRoute = getFocusedRouteNameFromRoute(route);

        const hideTabBar =
          route.name === 'Inbox' &&
          focusedRoute === 'ChatScreen';

        return {
          headerShown: false,
          tabBarActiveTintColor: Colors.accent,
          tabBarInactiveTintColor: Colors.textMuted,

          tabBarStyle: {
            display: hideTabBar ? 'none' : 'flex',
            backgroundColor: Colors.primary,
            borderTopColor: Colors.borderDark,
            height: 64 + insets.bottom,
            paddingTop: 6,
            paddingBottom: insets.bottom + 6,
          },

          tabBarLabel: t(TABS[route.name].label),
          tabBarLabelPosition: 'below-icon',
          tabBarAllowFontScaling: false,
          tabBarLabelStyle: {
            fontSize: 11,
            lineHeight: 15,
            fontWeight: '600',
          },

          tabBarIcon: ({ color, focused }) => (
            <Ionicons
              name={
                focused
                  ? TABS[route.name].icon
                  : `${TABS[route.name].icon}-outline`
              }
              size={22}
              color={color}
            />
          ),
        };
      }}
    >
      <Tab.Screen
        name="Dashboard"
        component={GatedDashboard}
        options={{
          tabBarBadge: pendingRequest ? '!' : undefined,
          tabBarBadgeStyle: { backgroundColor: Colors.accent, color: Colors.primary, fontSize: 10, fontWeight: '700' },
        }}
      />
      <Tab.Screen name="Appointments" component={BarberAppointmentsStackNavigator} />
      <Tab.Screen name="Schedule" component={GatedSchedule} />
      <Tab.Screen name="Profile" component={BarberProfileStackNavigator} />
      <Tab.Screen name="Inbox" component={ChatStackNavigator} options={inboxOptions(unread)} />
    </Tab.Navigator>
  );
};

// Root Stack Navigator
const BarberNavigator = () => {
  // Listen for customer booking requests on every barber screen
  useBarberIncomingRequests();

  // 'loading' | 'ready' | 'nosalon'
  const [gate, setGate] = useState('loading');
  const [checking, setChecking] = useState(false);
  const fetchMyProfile = useBarberStore(state => state.fetchMyProfile);

  const checkSalon = useCallback(async () => {
    setChecking(true);
    const result = await fetchMyProfile();

    if (result.success) {
      setGate(result.data?.currentBranchId ? 'ready' : 'nosalon');
    } else if (result.code === 'PROFILE_NOT_FOUND' || result.code === 'NO_SALON_ASSOCIATED') {
      setGate('nosalon');
    } else {
      // Network or server problem: do not lock the barber out.
      setGate('ready');
    }

    setChecking(false);
  }, [fetchMyProfile]);

  useEffect(() => {
    checkSalon();
  }, [checkSalon]);

  // Screens are rebuilt when the language changes, so every text is read again.
  const [language, setShownLanguage] = useState(getLanguage());
  useEffect(() => {
    const stop = onLanguageChange(setShownLanguage);
    loadLanguage();
    return stop;
  }, []);


  return (
    <SalonGateContext.Provider value={{ gate, checking, recheck: checkSalon }}>
    <View style={{ flex: 1 }} key={language}>
      <RootStack.Navigator screenOptions={{ headerShown: false }}>
        <RootStack.Screen name="BarberTabs" component={BarberTabNavigator} />
        <RootStack.Screen name="Notifications" component={NotificationsScreen} />
        <RootStack.Screen name="BookingRequestDetails" component={BookingRequestDetailsScreen} />
        <RootStack.Screen name="LeaveModal" component={LeaveModal} options={{ presentation: 'modal' }} />
        <RootStack.Screen name="Reviews" component={BarberReviewsScreen} />
        <RootStack.Screen name="BarberStatistics" component={StatisticsScreen} />
      </RootStack.Navigator>

      <IncomingRequestBanner />
      <BookingStatusToast />
    </View>
    </SalonGateContext.Provider>
  );
};

export default BarberNavigator;