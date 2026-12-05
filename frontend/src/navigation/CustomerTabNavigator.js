
import React, { useEffect } from 'react';

import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import ChatStackNavigator from './ChatStackNavigator';
import ExploreTabNavigator from './ExploreTabNavigator';
import CustomerProfileScreen from '../screens/Customer/Profile/CustomerProfileScreen';
import EditCustomerProfileScreen from '../screens/Customer/Profile/EditCustomerProfileScreen';
import BookingScreen from '../screens/Customer/Bookings/BookingScreen';
import UpdatePasswordScreen from '../screens/Auth/UpdatePasswordScreen';

import NotificationsScreen from '../screens/shared/notifications/NotificationsScreen';

import useNotificationStore from '../store/useNotificationStore';
import Colors from '../constants/Colors';

const Tab = createBottomTabNavigator();
const ProfileStack = createNativeStackNavigator();

const ProfileStackNavigator = () => {
  return (
    <ProfileStack.Navigator screenOptions={{ headerShown: false }}>
      <ProfileStack.Screen
        name="CustomerProfile"
        component={CustomerProfileScreen}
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

const CustomerTabNavigator = () => {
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
          fontSize: 11,
          fontWeight: '500',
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
          const icons = {
            Explore: 'compass-outline',
            Bookings: 'calendar-outline',
            Inbox: 'chatbubble-outline',
            Profile: 'person-outline',
            Notifications: 'notifications-outline',
          };

          return (
            <Ionicons
              name={icons[route.name] || 'ellipse-outline'}
              size={size}
              color={color}
            />
          );
        },
      })}
    >
      <Tab.Screen
        name="Explore"
        component={ExploreTabNavigator}
      />

      <Tab.Screen
        name="Bookings"
        component={BookingScreen}
      />

      <Tab.Screen
        name="Inbox"
        component={ChatStackNavigator}
      />

      <Tab.Screen
        name="Notifications"
        component={NotificationsScreen}
      />

      <Tab.Screen
        name="Profile"
        component={ProfileStackNavigator}
      />
    </Tab.Navigator>
  );
};

export default CustomerTabNavigator;
