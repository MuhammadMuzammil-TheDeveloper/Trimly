// Metro development sessions include salon registration for team testing.
// Release builds and all other features still use the explicit list.
const development = typeof __DEV__ !== 'undefined' && __DEV__ === true;
const enabled = (process.env.EXPO_PUBLIC_M5_FEATURES || '').split(',').map(v => v.trim());
export const supports = name =>
  (development && name === 'salonOnboarding') || enabled.includes(name);
