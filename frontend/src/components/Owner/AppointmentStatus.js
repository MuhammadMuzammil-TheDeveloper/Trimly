import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Colors from '../../constants/Colors';

const getStatusStyle = (status) => {
  const value = String(status || '').toUpperCase();

  if (['CONFIRMED', 'ACCEPTED'].includes(value)) {
    return { backgroundColor: '#E5F3EA', color: Colors.success };
  }

  if (value === 'PENDING') {
    return { backgroundColor: '#FFF2D9', color: '#B47B21' };
  }

  if (value === 'COMPLETED') {
    return { backgroundColor: '#E8E0D5', color: Colors.textSecondary };
  }

  if (['CANCELLED', 'REJECTED'].includes(value)) {
    return { backgroundColor: '#FCE8E6', color: Colors.error };
  }

  return {
    backgroundColor: Colors.surfaceSecondary,
    color: Colors.textSecondary,
  };
};

export default function AppointmentStatus({ status }) {
  const { backgroundColor, color } = getStatusStyle(status);
  return (
    <View style={[styles.statusPill, { backgroundColor }]}>
      <Text style={[styles.statusText, { color }]}>{status || 'Unknown'}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  statusPill: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  statusText: {
    fontSize: 9,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
});
