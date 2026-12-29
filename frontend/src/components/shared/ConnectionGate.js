import React, { useEffect, useRef, useSyncExternalStore } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  Pressable,
  ActivityIndicator,
  Animated,
  Easing,
  AppState,
  Keyboard,
  StatusBar,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import connection from '../../services/connection';
import useMotionEnabled from '../../hooks/useMotionEnabled';
import Colors from '../../constants/Colors';
import { ui, touch } from '../../theme/luxury';

const STRIPE = 36;

// A barber pole: it stands still while offline and turns while we look for the connection.
const Pole = ({ turning }) => {
  const shift = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!turning) return undefined;
    shift.setValue(0);
    const loop = Animated.loop(
      Animated.timing(shift, { toValue: STRIPE, duration: 700, easing: Easing.linear, useNativeDriver: true })
    );
    loop.start();
    return () => loop.stop();
  }, [turning, shift]);

  return (
    <View style={styles.pole} accessible={false} importantForAccessibility="no-hide-descendants">
      <View style={styles.cap} />
      <View style={styles.glass}>
        <Animated.View style={{ transform: [{ translateY: shift }] }}>
          {Array.from({ length: 9 }, (_, i) => (
            <View key={i} style={[styles.stripe, { top: i * STRIPE - STRIPE * 2 }]} />
          ))}
        </Animated.View>
      </View>
      <View style={styles.cap} />
    </View>
  );
};

const BANNERS = {
  slow: 'Your internet connection is unstable.',
  weak: 'Your internet connection is unstable.',
  server: "Can't reach Trimly right now. Retrying.",
};

// Sits above the whole app. The screens underneath stay mounted, so the user
// comes back to the same place with everything they had selected or typed.
const ConnectionGate = () => {
  const { status, reason, checking } = useSyncExternalStore(connection.subscribe, connection.getSnapshot);
  const motion = useMotionEnabled();
  const offline = status === 'offline';

  useEffect(() => {
    if (AppState.currentState !== 'background') connection.start();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') connection.start();
      else if (state === 'background') connection.stop();
    });
    return () => {
      subscription.remove();
      connection.stop();
    };
  }, []);

  useEffect(() => {
    if (offline) Keyboard.dismiss();
  }, [offline]);

  return (
    <>
      {status === 'unstable' && (
        // Lets touches through: it informs without interrupting.
        <SafeAreaView style={styles.bannerArea} edges={['top']} pointerEvents="none">
          <View style={styles.banner} accessibilityLiveRegion="polite">
            <View style={styles.dot} />
            <Text style={styles.bannerText}>{BANNERS[reason] || BANNERS.weak}</Text>
          </View>
        </SafeAreaView>
      )}

      <Modal
        visible={offline}
        animationType={motion ? 'fade' : 'none'}
        statusBarTranslucent
        onRequestClose={() => {}}
      >
        <StatusBar barStyle="light-content" backgroundColor={Colors.primary} />
        <SafeAreaView style={styles.screen}>
          <ScrollView contentContainerStyle={styles.content}>
            <Pole turning={offline && checking && motion} />

            <Text style={styles.title} accessibilityRole="header">You're Offline</Text>
            <Text style={styles.body}>
              It looks like your internet connection is unavailable. Please check your connection and try again.
            </Text>

            <View style={styles.statusRow} accessibilityLiveRegion="polite">
              <View style={[styles.dot, !checking && styles.dotOff]} />
              <Text style={styles.statusText}>
                {checking ? 'Checking your connection' : 'Still offline'}
              </Text>
            </View>

            <Pressable
              style={touch([styles.button, checking && styles.busy])}
              onPress={() => connection.check()}
              disabled={checking}
              accessibilityRole="button"
              accessibilityState={{ disabled: checking, busy: checking }}
            >
              {checking ? (
                <ActivityIndicator color={Colors.primary} />
              ) : (
                <Text style={styles.buttonText}>Try Again</Text>
              )}
            </Pressable>

            <Text style={styles.hint}>You'll return to where you were once you're back online.</Text>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.primary },
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  pole: { alignItems: 'center', marginBottom: 36 },
  cap: { width: 64, height: 14, borderRadius: 7, backgroundColor: Colors.secondary },
  glass: {
    width: 48,
    height: 144,
    overflow: 'hidden',
    backgroundColor: Colors.surfaceDark,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: Colors.borderDark,
  },
  stripe: {
    position: 'absolute',
    left: -24,
    width: 96,
    height: STRIPE / 2,
    backgroundColor: Colors.accent,
    transform: [{ rotate: '-32deg' }],
  },
  title: { color: Colors.textLight, fontSize: 28, fontWeight: '700', textAlign: 'center', marginBottom: 12 },
  body: { color: Colors.textMuted, fontSize: 15, lineHeight: 23, textAlign: 'center', maxWidth: 320 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 24, marginBottom: 16 },
  statusText: { color: Colors.textMuted, fontSize: 13 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Colors.warning },
  dotOff: { backgroundColor: Colors.error },
  button: {
    alignSelf: 'stretch',
    height: 52,
    borderRadius: ui.radius.pill,
    backgroundColor: Colors.secondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  busy: { opacity: 0.7 },
  buttonText: { color: Colors.primary, fontSize: 16, fontWeight: '800' },
  hint: { color: Colors.textMuted, fontSize: 12, textAlign: 'center', marginTop: 16 },
  bannerArea: { position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center', elevation: 20, zIndex: 20 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
    marginHorizontal: 16,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: ui.radius.pill,
    backgroundColor: Colors.surfaceDarkSecondary,
    borderWidth: 1,
    borderColor: Colors.secondary,
  },
  bannerText: { color: Colors.textLight, fontSize: 12, fontWeight: '600', flexShrink: 1 },
});

export default ConnectionGate;
