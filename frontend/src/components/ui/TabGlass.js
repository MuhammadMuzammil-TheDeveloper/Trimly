import React, { useEffect, useState } from 'react';
import { Animated, I18nManager, View } from 'react-native';
import { useTheme } from '../../theme/useTheme';

// The stock tab bar owns presses, navigation, badge rendering and accessibility.
// Follow the focused route so a prevented tap never moves the highlight.
export default function TabGlass({ index, count, animate, inset, bottom }) {
  const { luxury, radius, motion, spacing } = useTheme();
  const [width, setWidth] = useState(0);
  const [position] = useState(() => new Animated.Value(index));
  useEffect(() => {
    if (!animate) {
      position.setValue(index);
      return;
    }
    const glide = Animated.timing(position, {
      toValue: index, duration: motion.transition, useNativeDriver: true,
    });
    glide.start();
    return () => glide.stop();
  }, [index, position, animate, motion.transition]);

  const slot = width / count;
  const x = Animated.multiply(position, I18nManager.isRTL ? -slot : slot);
  return (
    <View pointerEvents="none" style={[luxury.glass, {
      position: 'absolute', left: inset, right: inset, top: spacing.xs,
      bottom: bottom + spacing.xs, borderRadius: radius.pill,
    }]}>
      <View onLayout={e => setWidth(e.nativeEvent.layout.width)}
        style={{ flex: 1, margin: spacing.xs - 1 }}>
        {slot > 0 && (
          <Animated.View style={[luxury.highlight, {
            position: 'absolute', start: 0, top: 0, bottom: 0,
            width: slot, borderRadius: radius.pill, transform: [{ translateX: x }],
          }]} />
        )}
      </View>
    </View>
  );
}
