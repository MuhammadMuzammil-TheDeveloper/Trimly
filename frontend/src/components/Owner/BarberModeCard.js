import { ui, touch } from '../../theme/luxury';
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Colors from '../../constants/Colors';
import ownerService from '../../services/ownerService';
import { switchMode } from '../../services/roleMode';
import { getBarberSocket } from '../../services/barberSocket';
import useAuthStore from '../../store/useAuthStore';
import { accountOf } from '../../utils/bookingUtils';

// "I also work as a barber" for an owner; once they do, the row switches to the barber side.
export default function BarberModeCard({ branchId, salonName }) {
  const user = useAuthStore(state => state.user);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sending = useRef(false);
  const barber = !!user?.roles?.includes('BARBER');
  const account = accountOf({ user });

  const enable = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError('');
    const still = () => accountOf(useAuthStore.getState()) === account;
    try {
      const data = await ownerService.enableBarberMode(useAuthStore.getState().token, branchId);
      if (!still()) return;
      useAuthStore.getState().updateUser({ roles: data.roles });
      // A new token carries the barber role; reconnecting joins the barber's live alerts.
      const refreshed = await useAuthStore.getState().refreshSession();
      if (refreshed?.success) {
        const socket = getBarberSocket();
        socket?.disconnect();
        socket?.connect();
      }
      if (!still()) return;
      Alert.alert('You are now a barber too',
        `Set your working hours in Staff so customers can book you at ${salonName}.`, [
          { text: 'Later', style: 'cancel' },
          { text: 'Switch to Barber', onPress: () => switchMode(account, 'Barber') },
        ]);
    } catch (failure) {
      if (still()) {
        setError(failure?.response?.data?.error?.message || failure.message || 'Could not add the barber role.');
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const press = () => {
    if (barber) return switchMode(account, 'Barber');
    if (!branchId) return setError('Choose an approved salon first.');
    Alert.alert('Work as a barber?', `You will be added to ${salonName} as a barber on this same account.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Yes, add me', onPress: enable },
    ]);
  };

  const title = barber ? 'Switch to Barber' : 'I also work as a barber';
  return (
    <View>
      <Pressable style={touch(styles.card)} onPress={press} disabled={busy} accessibilityRole="button" accessibilityLabel={title}>
        <View style={styles.icon}>
          <Ionicons name={barber ? 'swap-horizontal' : 'cut-outline'} size={20} color={Colors.secondary} />
        </View>
        <View style={styles.text}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.subtitle}>
            {barber ? 'See your own bookings and schedule' : 'Take bookings yourself, on this account'}
          </Text>
        </View>
        {busy ? <ActivityIndicator color={Colors.secondary} />
          : <Ionicons name="chevron-forward" size={16} color={Colors.textMuted} />}
      </Pressable>
      {!!error && <Text style={styles.error}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 64,
    marginHorizontal: 16,
    marginTop: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    ...ui.card,
  },
  icon: {
    width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
    backgroundColor: Colors.surfaceSecondary,
  },
  text: { flex: 1 },
  title: { color: Colors.text, fontSize: 15, fontWeight: '700' },
  subtitle: { color: Colors.textSecondary, fontSize: 12, marginTop: 2 },
  error: { color: Colors.error, fontSize: 12, marginHorizontal: 20, marginTop: 6 },
});
