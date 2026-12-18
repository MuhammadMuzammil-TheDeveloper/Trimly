import React, { createContext, useContext } from 'react';
import { View, ActivityIndicator } from 'react-native';

import NoSalonScreen from '../../screens/Barber/NoSalonScreen';
import Colors from '../../constants/Colors';

// gate: 'loading' | 'ready' | 'nosalon'
export const SalonGateContext = createContext({
  gate: 'ready',
  checking: false,
  recheck: () => {},
});

// Wraps screens that need a salon (dashboard, bookings, schedule).
// Profile, inbox, reviews and notifications stay available without one.
export const withSalonGate = (Screen) => {
  const Gated = (props) => {
    const { gate, checking, recheck } = useContext(SalonGateContext);

    if (gate === 'loading') {
      return (
        <View
          style={{
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: Colors.primary,
          }}
        >
          <ActivityIndicator color={Colors.accent} />
        </View>
      );
    }

    if (gate === 'nosalon') {
      return (
        <NoSalonScreen
          navigation={props.navigation}
          onRefresh={recheck}
          refreshing={checking}
        />
      );
    }

    return <Screen {...props} />;
  };

  Gated.displayName = `SalonGate(${Screen.displayName || Screen.name || 'Screen'})`;
  return Gated;
};
