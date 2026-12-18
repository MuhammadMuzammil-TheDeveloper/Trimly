import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  StatusBar,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import useAuthStore from '../../store/useAuthStore';

const COLORS = {
  background: '#F5F3ED',
  dark: '#181614',
  gold: '#E5C583',
  goldDark: '#B99A5B',
  white: '#FFFFFF',
  text: '#24211D',
  textSecondary: '#77716A',
  border: '#E9E5DC',
};

const STEPS = [
  'Share your registered phone number with the salon owner.',
  'The owner adds you to their salon from the Trimly app.',
  'Tap "Check again" and your dashboard will unlock.',
];

const NoSalonScreen = ({ navigation, onRefresh, refreshing }) => {
  const user = useAuthStore(state => state.user);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.dark} />

      <View style={styles.hero}>
        <View style={styles.orbit} />
        <View style={styles.iconCircle}>
          <Ionicons name="storefront-outline" size={30} color={COLORS.gold} />
        </View>
        <Text style={styles.eyebrow}>ALMOST THERE</Text>
        <Text style={styles.heading}>
          Waiting for a <Text style={styles.accent}>salon</Text>
        </Text>
        <Text style={styles.subheading}>
          {user?.name ? `Hi ${user.name}, y` : 'Y'}ou are not part of any salon
          yet. A salon owner needs to add you before you can take bookings.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>YOUR PHONE NUMBER</Text>
        <View style={styles.phoneBox}>
          <Ionicons name="call-outline" size={19} color={COLORS.goldDark} />
          <Text style={styles.phone}>{user?.phone || 'Not available'}</Text>
        </View>

        <Text style={[styles.label, { marginTop: 22 }]}>WHAT TO DO</Text>
        {STEPS.map((step, index) => (
          <View key={step} style={styles.stepRow}>
            <View style={styles.stepBadge}>
              <Text style={styles.stepNumber}>{index + 1}</Text>
            </View>
            <Text style={styles.stepText}>{step}</Text>
          </View>
        ))}

        <TouchableOpacity
          style={[styles.primaryButton, refreshing && styles.disabled]}
          onPress={onRefresh}
          disabled={refreshing}
          activeOpacity={0.85}
        >
          {refreshing ? (
            <ActivityIndicator color={COLORS.dark} />
          ) : (
            <>
              <Ionicons name="refresh" size={18} color={COLORS.dark} />
              <Text style={styles.primaryText}>Check again</Text>
            </>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.logoutButton}
          onPress={() => navigation?.navigate('Profile')}
          activeOpacity={0.7}
        >
          <Text style={styles.logoutText}>View my profile</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  hero: {
    backgroundColor: COLORS.dark,
    paddingHorizontal: 25,
    paddingTop: 30,
    paddingBottom: 48,
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
    overflow: 'hidden',
  },
  orbit: {
    position: 'absolute',
    width: 210,
    height: 210,
    borderRadius: 105,
    borderWidth: 1,
    borderColor: 'rgba(229,197,131,0.10)',
    right: -105,
    top: 40,
  },
  iconCircle: {
    width: 62,
    height: 62,
    borderRadius: 31,
    borderWidth: 1,
    borderColor: 'rgba(229,197,131,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 22,
  },
  eyebrow: {
    color: COLORS.gold,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 2.5,
    marginBottom: 12,
  },
  heading: {
    color: COLORS.white,
    fontSize: 32,
    fontWeight: '600',
    lineHeight: 40,
  },
  accent: { color: COLORS.gold },
  subheading: {
    color: '#B7B0A5',
    fontSize: 14,
    lineHeight: 21,
    marginTop: 12,
  },
  card: {
    backgroundColor: COLORS.white,
    marginHorizontal: 18,
    marginTop: -23,
    borderRadius: 22,
    padding: 22,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.07,
    shadowRadius: 15,
    elevation: 5,
  },
  label: {
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.2,
    marginBottom: 10,
  },
  phoneBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    backgroundColor: '#FCFBF8',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 15,
  },
  phone: { color: COLORS.text, fontSize: 16, fontWeight: '700', letterSpacing: 1 },
  stepRow: { flexDirection: 'row', gap: 12, marginBottom: 12 },
  stepBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: COLORS.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumber: { color: COLORS.dark, fontSize: 12, fontWeight: '700' },
  stepText: { flex: 1, color: COLORS.text, fontSize: 13, lineHeight: 19 },
  primaryButton: {
    minHeight: 54,
    backgroundColor: COLORS.gold,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginTop: 14,
  },
  disabled: { opacity: 0.6 },
  primaryText: { color: COLORS.dark, fontSize: 15, fontWeight: '700' },
  logoutButton: { alignSelf: 'center', marginTop: 18, padding: 6 },
  logoutText: { color: COLORS.goldDark, fontSize: 14, fontWeight: '700' },
});

export default NoSalonScreen;
