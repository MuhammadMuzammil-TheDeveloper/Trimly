import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import ChatListScreen from '../screens/shared/chat/ChatListScreen';
import ChatScreen from '../screens/shared/chat/ChatScreen';

const ChatStack = createNativeStackNavigator();


const ChatStackNavigator = () => {
  return (
    <ChatStack.Navigator
      screenOptions={{ headerShown: false }}
    >
      <ChatStack.Screen
        name="ChatList"
        component={ChatListScreen}
      />

      {/* The tab bar is hidden for this screen by the tab navigators
          (see getFocusedRouteNameFromRoute in the Customer/Barber tab files). */}
      <ChatStack.Screen
        name="ChatScreen"
        component={ChatScreen}
      />
    </ChatStack.Navigator>
  );
};


export default ChatStackNavigator;