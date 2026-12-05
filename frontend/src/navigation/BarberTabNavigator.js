
import React, { useEffect } from 'react';

import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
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
import NotificationsScreen from '../screens/shared/notifications/NotificationsScreen';

import Colors from '../constants/Colors';
import LeaveModal from '../components/Barber/LeaveModal';
import EditCustomerProfileScreen from '../screens/Customer/Profile/EditCustomerProfileScreen';

import useNotificationStore from '../store/useNotificationStore';

const Tab = createBottomTabNavigator();
const ProfileStack = createNativeStackNavigator();
const AppointmentStack = createNativeStackNavigator();
const RootStack = createNativeStackNavigator();

// Profile Stack
const BarberProfileStackNavigator = () => {
  return (
    <ProfileStack.Navigator screenOptions={{ headerShown: false }}>
      <ProfileStack.Screen
        name="BarberProfile"
        component={BarberProfileScreen}
      />

      <ProfileStack.Screen
        name="EditCustomerProfile"
        component={EditCustomerProfileScreen}
      />

      <ProfileStack.Screen
        name="UpdatePassword"
        component={UpdatePasswordScreen}
      />
    </ProfileStack.Navigator>
  );
};

// Appointments Stack
const BarberAppointmentsStackNavigator = () => {
  return (
    <AppointmentStack.Navigator screenOptions={{ headerShown: false }}>
      <AppointmentStack.Screen
        name="BarberAppointments"
        component={BarberAppointmentsScreen}
      />

      <AppointmentStack.Screen
        name="AppointmentDetails"
        component={AppointmentDetailsScreen}
      />
    </AppointmentStack.Navigator>
  );
};

// Bottom Tab Navigator
const BarberTabNavigator = () => {
  const unreadCount = useNotificationStore(
    (state) => state.unreadCount
  );

  const fetchUnreadCount = useNotificationStore(
    (state) => state.fetchUnreadCount
  );

  useEffect(() => {
    fetchUnreadCount();
  }, [fetchUnreadCount]);

  return (
    <Tab.Navigator
      initialRouteName="Dashboard"
      screenOptions={({ route }) => ({
        headerShown: false,

        tabBarActiveTintColor: Colors.accent,
        tabBarInactiveTintColor: Colors.textMuted,

        tabBarStyle: {
          backgroundColor: Colors.primary,
          borderTopColor: Colors.borderDark,
          height: 65,
          paddingTop: 8,
          paddingBottom: 8,
        },

        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
        },

        tabBarBadge:
          route.name === 'Notifications' && unreadCount > 0
            ? unreadCount > 99
              ? '99+'
              : unreadCount
            : undefined,

        tabBarBadgeStyle: {
          backgroundColor: Colors.accent,
          color: Colors.primary,
          fontSize: 10,
          fontWeight: '700',
        },

        tabBarIcon: ({ color, size }) => {
          let iconName;

          switch (route.name) {
            case 'Dashboard':
              iconName = 'grid-outline';
              break;

            case 'Appointments':
              iconName = 'calendar-outline';
              break;

            case 'Schedule':
              iconName = 'time-outline';
              break;

            case 'Profile':
              iconName = 'person-outline';
              break;

            case 'Inbox':
              iconName = 'chatbubble-outline';
              break;

            case 'Notifications':
              iconName = 'notifications-outline';
              break;

            default:
              iconName = 'ellipse-outline';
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
      <Tab.Screen
        name="Dashboard"
        component={BarberDashboardScreen}
      />

      <Tab.Screen
        name="Appointments"
        component={BarberAppointmentsStackNavigator}
      />

      <Tab.Screen
        name="Schedule"
        component={BarberScheduleScreen}
      />

      <Tab.Screen
        name="Profile"
        component={BarberProfileStackNavigator}
      />

      <Tab.Screen
        name="Inbox"
        component={ChatStackNavigator}
      />

      <Tab.Screen
        name="Notifications"
        component={NotificationsScreen}
      />
    </Tab.Navigator>
  );
};

// Root Stack Navigator
const BarberNavigator = () => {
  return (
    <RootStack.Navigator screenOptions={{ headerShown: false }}>
      <RootStack.Screen
        name="BarberTabs"
        component={BarberTabNavigator}
      />

      <RootStack.Screen
        name="BookingRequestDetails"
        component={BookingRequestDetailsScreen}
      />

      <RootStack.Screen
        name="LeaveModal"
        component={LeaveModal}
        options={{
          presentation: 'modal',
        }}
      />

      <RootStack.Screen
        name="Reviews"
        component={BarberReviewsScreen}
      />
    </RootStack.Navigator>
  );
};

export default BarberNavigator;
