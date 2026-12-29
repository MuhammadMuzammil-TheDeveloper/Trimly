import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Animated, StatusBar, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { currentToast, subscribeToast } from '../../utils/toast';
import useMotionEnabled from '../../hooks/useMotionEnabled';
import Colors from '../../constants/Colors';

const KINDS = {
  success: { icon: 'checkmark-circle', color: Colors.success },
  error: { icon: 'close-circle', color: Colors.error },
  warning: { icon: 'alert-circle', color: Colors.warning },
  info: { icon: 'information-circle', color: Colors.accent },
};

// An open Modal covers the app, so it mounts its own host. Only the newest one draws.
let hosts = [];
const hostListeners = new Set();
const subscribeHosts = listener => {
  hostListeners.add(listener);
  return () => hostListeners.delete(listener);
};
const topHost = () => hosts[hosts.length - 1];
const setHosts = next => {
  hosts = next;
  hostListeners.forEach(listener => listener());
};

const Toast = ({ toast }) => {
  const motion = useMotionEnabled();
  const shown = useRef(new Animated.Value(0)).current;
  const [item, setItem] = useState(toast);

  useEffect(() => {
    if (toast) setItem(toast);
    Animated.timing(shown, { toValue: toast ? 1 : 0, duration: motion ? 200 : 0, useNativeDriver: true })
      .start(({ finished }) => { if (finished && !toast) setItem(null); });
  }, [toast, motion, shown]);

  if (!item) return null;
  const kind = KINDS[item.type] || KINDS.info;
  return (
    // Touches pass through, so it never blocks a button.
    <View style={styles.area} pointerEvents="none">
      <Animated.View
        style={[styles.toast, { borderColor: kind.color, opacity: shown,
          transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [-12, 0] }) }] }]}
        accessibilityLiveRegion="polite"
        accessibilityRole="alert"
      >
        <Ionicons name={kind.icon} size={20} color={kind.color} />
        <Text style={styles.text}>{item.message}</Text>
      </Animated.View>
    </View>
  );
};

export default function ToastHost() {
  const id = useRef({}).current;
  useEffect(() => {
    setHosts([...hosts, id]);
    return () => setHosts(hosts.filter(host => host !== id));
  }, [id]);
  const top = useSyncExternalStore(subscribeHosts, topHost);
  const toast = useSyncExternalStore(subscribeToast, currentToast);
  return top === id ? <Toast toast={toast} /> : null;
}

const styles = StyleSheet.create({
  // Below the status bar and the screen header's top edge.
  area: {
    position: 'absolute',
    top: (StatusBar?.currentHeight || 24) + 44,
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 1000,
    elevation: 1000,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    maxWidth: 420,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    backgroundColor: Colors.primary,
  },
  text: { flexShrink: 1, color: Colors.textLight, fontSize: 13, lineHeight: 18, fontWeight: '600' },
});
