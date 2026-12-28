import React from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getFocusedRouteNameFromRoute } from '@react-navigation/native';
import TabGlass from '../components/ui/TabGlass';
import { TabIcon } from '../components/ui/Surfaces';
import useMotionEnabled from '../hooks/useMotionEnabled';
import { useTheme } from '../theme/useTheme';

// Use the same ordered definitions for icons and the moving indicator.
// Keep native tab presses, badges and the nested navigation stacks intact.
export default function useGlassTabs(tabs) {
  const { bottom, left, right } = useSafeAreaInsets();
  const { colors, minTouchSize, spacing, typography } = useTheme();
  const motion = useMotionEnabled();
  const routes = Object.keys(tabs);
  const compact = routes.length > 4;
  const inset = Math.max(left || 0, right || 0) + (compact ? spacing.xs : spacing.md);

  return ({ route }) => {
    const hidden = route.name === 'Inbox' && getFocusedRouteNameFromRoute(route) === 'ChatScreen';
    const item = tabs[route.name];
    return {
      headerShown: false,
      animation: motion ? 'fade' : 'none',
      tabBarActiveTintColor: colors.onChrome,
      tabBarInactiveTintColor: colors.onChromeMuted,
      tabBarBackground: () => (
        <TabGlass index={routes.indexOf(route.name)} count={routes.length}
          animate={motion} inset={inset} bottom={bottom} />
      ),
      tabBarStyle: {
        display: hidden ? 'none' : 'flex',
        backgroundColor: colors.background,
        borderTopWidth: 0, elevation: 0, shadowOpacity: 0,
        paddingHorizontal: inset + spacing.xs,
        height: 76 + bottom,
        paddingTop: spacing.sm,
        paddingBottom: bottom + spacing.sm,
      },
      tabBarLabelPosition: 'below-icon',
      tabBarAllowFontScaling: false,
      tabBarLabelStyle: compact ? { ...typography.caption, fontSize: 11, fontWeight: '600' } : typography.caption,
      tabBarIconStyle: { width: minTouchSize, height: 30 },
      tabBarIcon: ({ focused }) => (
        <TabIcon sliding name={typeof item === 'string' ? item : item.icon} focused={focused} />
      ),
    };
  };
}
