import React from 'react';
import { View } from 'react-native';
import OwnerTabNavigator from './OwnerTabNavigator';
import IncomingRequestBanner from '../components/Barber/IncomingRequestBanner';
import useBarberIncomingRequests from '../hooks/useBarberIncomingRequests';
import useAuthStore from '../store/useAuthStore';

// An owner who is also a barber still hears new booking requests on the owner side.
const OwnerBarberAlerts = () => {
  useBarberIncomingRequests();
  return <IncomingRequestBanner />;
};

export default function OwnerArea() {
  const barber = useAuthStore(state => !!state.user?.roles?.includes('BARBER'));
  return (
    // The wrapper stays for every owner, so becoming a barber does not remount the owner screens.
    <View style={{ flex: 1 }}>
      <OwnerTabNavigator />
      {barber && <OwnerBarberAlerts />}
    </View>
  );
}
