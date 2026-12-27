import { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { create } from 'zustand';
import { themes } from './themes';

// Session-only. Existing screens can keep importing constants/Colors during migration.
const useSelection = create(() => ({ name: 'light' }));

export function setTheme(name) {
  if (typeof name !== 'string' || !Object.prototype.hasOwnProperty.call(themes, name)) {
    throw new RangeError('Unknown Trimly theme');
  }
  if (useSelection.getState().name !== name) useSelection.setState({ name });
}

export function useTheme() {
  return useSelection(state => themes[state.name]);
}

// Define the factory at module scope so regular renders reuse the same styles.
// In the component use const styles = useThemedStyles(makeStyles).
export function useThemedStyles(factory) {
  const theme = useTheme();
  return useMemo(() => StyleSheet.create(factory(theme)), [theme, factory]);
}
