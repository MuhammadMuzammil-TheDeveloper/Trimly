import React from 'react';
import RootNavigator from './src/navigation/RootNavigator';
import ConnectionGate from './src/components/shared/ConnectionGate';
import ToastHost from './src/components/shared/ToastHost';

export default function App() {
  return (
    <>
      <RootNavigator />
      <ConnectionGate />
      <ToastHost />
    </>
  );
}