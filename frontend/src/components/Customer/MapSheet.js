import React, { useEffect, useRef } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';
import Colors from '../../constants/Colors';

/**
 * The sheet over the map. `stops` gives the visible height at each resting place, in points,
 * and `stop` names the current one. The heading is also the drag handle.
 */
export default function MapSheet({ max, stops, stop, onStop, onHeading, heading, children }) {
  const y = useRef(new Animated.Value(max)).current;
  const start = useRef(0);
  const rest = max - stops[stop];
  const now = useRef({});
  now.current = { max, stops, stop, onStop, rest };

  const settle = useRef(toValue => Animated.spring(y, {
    toValue, useNativeDriver: true, tension: 70, friction: 13, overshootClamping: true,
  }).start()).current;

  useEffect(() => { settle(rest); }, [rest, settle]);

  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_, move) => Math.abs(move.dy) > 6 && Math.abs(move.dy) > Math.abs(move.dx),
    onPanResponderGrant: () => {
      start.current = now.current.rest;
      y.stopAnimation(value => { start.current = value; });
    },
    onPanResponderMove: (_, move) => {
      y.setValue(Math.max(0, Math.min(now.current.max - 40, start.current + move.dy)));
    },
    onPanResponderRelease: (_, move) => {
      const state = now.current;
      const names = Object.keys(state.stops).sort((a, b) => state.stops[a] - state.stops[b]);
      const at = names.indexOf(state.stop);
      const visible = state.max - (start.current + move.dy);
      let next = names.reduce((best, name) =>
        (Math.abs(state.stops[name] - visible) < Math.abs(state.stops[best] - visible) ? name : best));
      if (move.vy < -0.5) next = names[Math.min(names.length - 1, at + 1)];
      if (move.vy > 0.5) next = names[Math.max(0, at - 1)];
      if (next === state.stop) settle(state.rest);
      else state.onStop(next);
    },
    onPanResponderTerminate: () => settle(now.current.rest),
  })).current;

  return (
    <Animated.View style={[styles.sheet, { height: max, transform: [{ translateY: y }] }]}>
      <View {...pan.panHandlers} onLayout={onHeading}>
        <View style={styles.handle} />
        {heading}
      </View>
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: Colors.surface,
    borderTopLeftRadius: 24, borderTopRightRadius: 24, elevation: 14, shadowColor: Colors.black, shadowOpacity: 0.12,
    shadowRadius: 12, shadowOffset: { width: 0, height: -3 } },
  handle: { alignSelf: 'center', width: 40, height: 4, marginTop: 9, marginBottom: 5, borderRadius: 2,
    backgroundColor: Colors.border },
});
