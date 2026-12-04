import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import ChatListScreen from '../screens/shared/chat/ChatListScreen';
import ChatScreen from '../screens/shared/chat/ChatScreen';

const ChatStack = createNativeStackNavigator();

const ChatStackNavigator = () => {
  return (
    <ChatStack.Navigator screenOptions={{ headerShown: false }}>
      <ChatStack.Screen
        name="ChatList"
        component={ChatListScreen}
      />

      <ChatStack.Screen
        name="ChatScreen"
        component={ChatScreen}
      />
    </ChatStack.Navigator>
  );
};

export default ChatStackNavigator;