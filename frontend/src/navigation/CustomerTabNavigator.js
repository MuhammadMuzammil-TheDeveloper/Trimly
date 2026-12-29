import React from 'react';

import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import useGlassTabs from './useGlassTabs';

import ChatStackNavigator from './ChatStackNavigator';
import ExploreTabNavigator from './ExploreTabNavigator';
import CustomerProfileScreen from '../screens/Customer/Profile/CustomerProfileScreen';
import EditCustomerProfileScreen from '../screens/Customer/Profile/EditCustomerProfileScreen';
import BookingScreen from '../screens/Customer/Bookings/BookingScreen';
import UpdatePasswordScreen from '../screens/Auth/UpdatePasswordScreen';
import ChangeContactScreen from '../screens/Auth/ChangeContactScreen';
import NotificationsScreen from '../screens/shared/notifications/NotificationsScreen';

import useUnreadChats, { inboxOptions } from '../hooks/useUnreadChats';

const Tab = createBottomTabNavigator();
const ProfileStack = createNativeStackNavigator();
const RootStack = createNativeStackNavigator();

const ICONS = {
  Explore: 'compass',
  Bookings: 'calendar',
  Inbox: 'chatbubble',
  Profile: 'person',
};

// Profile Stack
const ProfileStackNavigator = () => (
  <ProfileStack.Navigator screenOptions={{ headerShown: false }}>
    <ProfileStack.Screen name="CustomerProfile" component={CustomerProfileScreen} />
    <ProfileStack.Screen name="EditCustomerProfile" component={EditCustomerProfileScreen} />
    <ProfileStack.Screen name="UpdatePassword" component={UpdatePasswordScreen} />
    <ProfileStack.Screen name="ChangeContact" component={ChangeContactScreen} />
  </ProfileStack.Navigator>
);

// Bottom Tab Navigator

const CustomerTabs = () => {
  const options = useGlassTabs(ICONS);
  const unread = useUnreadChats();

  return (
    <Tab.Navigator
      screenOptions={options}
    >
      <Tab.Screen name="Explore" component={ExploreTabNavigator} />
      <Tab.Screen name="Bookings" component={BookingScreen} />
      <Tab.Screen
        name="Inbox"
        component={ChatStackNavigator}
        options={inboxOptions(unread)}
      />
      <Tab.Screen name="Profile" component={ProfileStackNavigator} />
    </Tab.Navigator>
  );
};


// Root Stack Navigator
const CustomerTabNavigator = () => (
  <RootStack.Navigator screenOptions={{ headerShown: false }}>
    <RootStack.Screen name="CustomerTabs" component={CustomerTabs} />
    <RootStack.Screen name="Notifications" component={NotificationsScreen} />
  </RootStack.Navigator>
);

export default CustomerTabNavigator;
