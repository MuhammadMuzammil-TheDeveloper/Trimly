import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

// Start still. A change event takes priority over a late initial read.
export default function useMotionEnabled() {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let initial = true;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', reduced => {
      initial = false;
      setEnabled(!reduced);
    });
    AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (initial) setEnabled(!reduced);
    }).catch(() => {});
    return () => {
      initial = false;
      subscription.remove();
    };
  }, []);
  return enabled;
}
