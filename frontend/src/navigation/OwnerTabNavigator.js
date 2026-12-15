import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import Colors from '../constants/Colors';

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

const OwnerTabNavigator = () => (
  <Stack.Navigator initialRouteName="OwnerTabs" screenOptions={{ headerShown: false }}>
    {/* Main tabs */}
    <Stack.Screen name="OwnerTabs" component={OwnerTabs} />

    {/* Hub navigation */}
    <Stack.Screen name="OwnerAppointments" component={OwnerAppointmentsScreen} />
    <Stack.Screen name="OwnerAppointmentDetails" component={OwnerAppointmentsDetailsScreen} />
    <Stack.Screen name="OwnerAnalytics" component={OwnerAnalyticsContainer} />
    <Stack.Screen name="OwnerReviews" component={OwnerReviewsScreen} />
    <Stack.Screen name="OwnerWalkIn" component={OwnerWalkInScreen} />
    <Stack.Screen name="OwnerStoreHours" component={OwnerStoreHoursScreen} />

    {/* Profile navigation */}
    <Stack.Screen name="OwnerServices" component={OwnerServicesScreen} />

    {/* Staff management navigation */}
    <Stack.Screen name="OwnerBarberDetails" component={OwnerBarberDetailsScreen} />
    <Stack.Screen name="OwnerBarberStatistics" component={StatisticsScreen} />
    <Stack.Screen name="OwnerBarberBookings" component={OwnerBarberBookingsScreen} />
    <Stack.Screen name="OwnerAddBarber" component={AddBarberModal} options={{ presentation: 'modal' }} />
    <Stack.Screen name="OwnerBarberSchedule" component={BarberScheduleModal} options={{ presentation: 'modal' }} />
  </Stack.Navigator>
);

export default OwnerTabNavigator;