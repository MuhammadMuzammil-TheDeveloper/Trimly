
import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import Colors from '../constants/Colors';

// Main tab screens
import OwnerHubScreen from '../screens/Owner/OwnerHubScreen';
import OwnerProfileScreen from '../screens/Owner/OwnerProfileScreen';
import OwnerStaffScreen from '../screens/Owner/OwnerStaffScreen';

// Hub screens
import OwnerAppointmentsScreen from '../screens/Owner/Hub/OwnerAppointmentsScreen';
import OwnerAppointmentsDetailsScreen from '../screens/Owner/Hub/OwnerAppointmentsDetailsScreen';
import OwnerAnalyticsScreen from '../screens/Owner/Hub/OwnerAnalyticsScreen';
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

const OwnerTabs = () => {
  return (
    <Tab.Navigator
      initialRouteName="Hub"
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: Colors.secondary,
        tabBarInactiveTintColor: Colors.textMuted,
        tabBarStyle: {
          backgroundColor: Colors.surface,
          borderTopColor: Colors.border,
          height: 65,
          paddingTop: 8,
          paddingBottom: 8,
        },
        tabBarLabelStyle: {
          fontSize: 12,
          fontWeight: '600',
        },
        tabBarIcon: ({ color, size }) => {
          let iconName;

          if (route.name === 'Hub') {
            iconName = 'grid-outline';
          } else if (route.name === 'Profile') {
            iconName = 'person-outline';
          } else if (route.name === 'Staff') {
            iconName = 'people-outline';
          }

          return (
            <Ionicons
              name={iconName}
              size={size}
              color={color}
            />
          );
        },
      })}
    >
      <Tab.Screen name="Hub" component={OwnerHubScreen} />
      <Tab.Screen name="Profile" component={OwnerProfileScreen} />
      <Tab.Screen name="Staff" component={OwnerStaffScreen} />
    </Tab.Navigator>
  );
};

const OwnerTabNavigator = () => {
  return (
    <Stack.Navigator
      initialRouteName="OwnerTabs"
      screenOptions={{
        headerShown: false,
      }}
    >
      {/* Main tabs */}
      <Stack.Screen name="OwnerTabs" component={OwnerTabs} />

      {/* Hub navigation */}
      <Stack.Screen
        name="OwnerAppointments"
        component={OwnerAppointmentsScreen}
      />
      <Stack.Screen
        name="OwnerAppointmentDetails"
        component={OwnerAppointmentsDetailsScreen}
      />
      <Stack.Screen
        name="OwnerAnalytics"
        component={OwnerAnalyticsScreen}
      />
      <Stack.Screen
        name="OwnerReviews"
        component={OwnerReviewsScreen}
      />
      <Stack.Screen
        name="OwnerWalkIn"
        component={OwnerWalkInScreen}
      />
      <Stack.Screen
        name="OwnerStoreHours"
        component={OwnerStoreHoursScreen}
      />

      {/* Profile navigation */}
      <Stack.Screen
        name="OwnerServices"
        component={OwnerServicesScreen}
      />

      {/* Staff Management navigation */}
      <Stack.Screen
        name="OwnerBarberDetails"
        component={OwnerBarberDetailsScreen}
      />
      <Stack.Screen
        name="OwnerBarberBookings"
        component={OwnerBarberBookingsScreen}
      />
      <Stack.Screen
        name="OwnerAddBarber"
        component={AddBarberModal}
        options={{ presentation: 'modal' }}
      />
      <Stack.Screen
        name="OwnerBarberSchedule"
        component={BarberScheduleModal}
        options={{ presentation: 'modal' }}
      />
    </Stack.Navigator>
  );
};

export default OwnerTabNavigator;
