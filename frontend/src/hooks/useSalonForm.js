import { useEffect, useRef } from 'react';
import { Alert } from 'react-native';
import { STILL_SAVING, holdEdits } from '../utils/unsavedEdits';

// An owner form that belongs to one salon. A feedback alert can switch the salon, so the form is asked first:
// a write that is running keeps the owner here, typed work needs a yes, an untouched form just closes.
export default function useSalonForm({ open = true, dirty = false, busy = false, close }) {
  const latest = useRef();
  latest.current = { busy, close };
  // Registered on every render, so it always knows the latest text.
  useEffect(() => (open || busy ? holdEdits(leave => {
    const go = () => {
      if (latest.current.busy) return;
      latest.current.close?.();
      leave();
    };
    if (busy) Alert.alert(...STILL_SAVING);
    else if (!dirty) go();
    else Alert.alert('Your changes are not saved', 'Opening the notification closes this form and discards what you entered.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard and open', style: 'destructive', onPress: go },
    ]);
  }, 'ownerReviews') : undefined));
}
