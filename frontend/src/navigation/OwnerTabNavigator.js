import NotificationsScreen from '../screens/shared/notifications/NotificationsScreen';
import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import Colors from '../constants/Colors';
import { supports } from '../utils/featureFlags';

// Salon registration (salonOnboarding flag)
import OwnerGate from '../screens/Owner/Onboarding/OwnerGate';
import SalonApplicationsScreen from '../screens/Owner/Onboarding/SalonApplicationsScreen';
import SalonApplicationFormScreen from '../screens/Owner/Onboarding/SalonApplicationFormScreen';

// Main tab screens
import OwnerHubScreen from '../screens/Owner/OwnerHubScreen';
import OwnerProfileScreen from '../screens/Owner/OwnerProfileScreen';
import OwnerStaffScreen from '../screens/Owner/OwnerStaffScreen';

// Hub screens
import OwnerAppointmentsScreen from '../screens/Owner/Hub/OwnerAppointmentsScreen';
import OwnerAppointmentsDetailsScreen from '../screens/Owner/Hub/OwnerAppointmentsDetailsScreen';
import OwnerAnalyticsContainer from '../screens/Owner/Hub/OwnerAnalyticsContainer';
import StatisticsScreen from '../screens/shared/statistics/StatisticsScreen';
import OwnerReviewsScreen from '../screens/Owner/Hub/OwnerReviewsScreen';
import OwnerWalkInScreen from '../screens/Owner/Hub/OwnerWalkInScreen';
import OwnerStoreHoursScreen from '../screens/Owner/Hub/OwnerStoreHoursScreen';
import OwnerDiscountSuggestionsScreen from '../screens/Owner/Hub/OwnerDiscountSuggestionsScreen';
import OwnerScheduleRequestsScreen from '../screens/Owner/Hub/OwnerScheduleRequestsScreen';

// Profile screens
import OwnerServicesScreen from '../screens/Owner/Profile/OwnerServicesScreen';

// Staff screens
import OwnerBarberDetailsScreen from '../screens/Owner/Staff/OwnerBarberDetailsScreen';
import OwnerBarberBookingsScreen from '../screens/Owner/Staff/OwnerBarberBookingsScreen';
import AddBarberModal from '../screens/Owner/Staff/AddBarberModal';
import BarberScheduleModal from '../screens/Owner/Staff/BarberScheduleModal';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

const ICONS = { Hub: 'grid', Profile: 'person', Staff: 'people' };

const OwnerTabs = () => {
  const insets = useSafeAreaInsets();

  return (
    <Tab.Navigator
      initialRouteName="Hub"
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: Colors.accent,
        tabBarInactiveTintColor: Colors.textMuted,
        tabBarStyle: {
          backgroundColor: Colors.primary,
          borderTopColor: Colors.borderDark,
          height: 64 + insets.bottom,
          paddingTop: 6,
          paddingBottom: insets.bottom + 6,
        },
        tabBarLabelPosition: 'below-icon',
        tabBarAllowFontScaling: false,
        tabBarLabelStyle: { fontSize: 11, lineHeight: 15, fontWeight: '600' },
        tabBarIcon: ({ color, focused }) => (
          <Ionicons
            name={focused ? ICONS[route.name] : `${ICONS[route.name]}-outline`}
            size={22}
            color={color}
          />
        ),
      })}
    >
      <Tab.Screen name="Hub" component={OwnerHubScreen} />
      <Tab.Screen name="Profile" component={OwnerProfileScreen} />
      <Tab.Screen name="Staff" component={OwnerStaffScreen} />
    </Tab.Navigator>
  );
};

const OwnerStack = () => (
  <Stack.Navigator initialRouteName="OwnerTabs" screenOptions={{ headerShown: false }}>
    <Stack.Screen name="Notifications" component={NotificationsScreen} />
    {/* Main tabs */}
    <Stack.Screen name="OwnerTabs" component={OwnerTabs} />

    {/* Hub navigation */}
    <Stack.Screen name="OwnerAppointments" component={OwnerAppointmentsScreen} />
    <Stack.Screen name="OwnerAppointmentDetails" component={OwnerAppointmentsDetailsScreen} />
    <Stack.Screen name="OwnerAnalytics" component={OwnerAnalyticsContainer} />
    <Stack.Screen name="OwnerReviews" component={OwnerReviewsScreen} />
    <Stack.Screen name="OwnerWalkIn" component={OwnerWalkInScreen} />
    <Stack.Screen name="OwnerStoreHours" component={OwnerStoreHoursScreen} />
    <Stack.Screen name="OwnerDiscountSuggestions" component={OwnerDiscountSuggestionsScreen} />
    <Stack.Screen name="OwnerScheduleRequests" component={OwnerScheduleRequestsScreen} />

    {/* Profile navigation */}
    <Stack.Screen name="OwnerServices" component={OwnerServicesScreen} />

    {/* Staff management navigation */}
    <Stack.Screen name="OwnerBarberDetails" component={OwnerBarberDetailsScreen} />
    <Stack.Screen name="OwnerBarberStatistics" component={StatisticsScreen} />
    <Stack.Screen name="OwnerBarberBookings" component={OwnerBarberBookingsScreen} />
    <Stack.Screen name="OwnerAddBarber" component={AddBarberModal} options={{ presentation: 'modal' }} />
    <Stack.Screen name="OwnerBarberSchedule" component={BarberScheduleModal} options={{ presentation: 'modal' }} />

    {/* Salon applications: reached from Profile > My salons */}
    {supports('salonOnboarding') && <>
      <Stack.Screen name="OwnerApplications" component={SalonApplicationsScreen} />
      <Stack.Screen name="OwnerApplicationForm" component={SalonApplicationFormScreen} />
    </>}
  </Stack.Navigator>
);

// Before any salon is approved only registration is reachable, so back and deep links
// cannot land on an operational screen.
const OnboardingStack = () => (
  <Stack.Navigator initialRouteName="OwnerApplications" screenOptions={{ headerShown: false }}>
    <Stack.Screen name="OwnerApplications" component={SalonApplicationsScreen} />
    <Stack.Screen name="OwnerApplicationForm" component={SalonApplicationFormScreen} />
  </Stack.Navigator>
);

const OwnerTabNavigator = () => (
  supports('salonOnboarding')
    ? <OwnerGate operating={<OwnerStack />} onboarding={<OnboardingStack />} />
    : <OwnerStack />
);

export default OwnerTabNavigator;