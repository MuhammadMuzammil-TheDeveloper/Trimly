import * as SecureStore from 'expo-secure-store';
import navigationRef from '../navigation/navigationRef';

// Remembered per account, so another user of the phone never inherits it.
const key = account => `roleMode_${account}`;

export async function readMode(account) {
  try {
    return await SecureStore.getItemAsync(key(account));
  } catch {
    return null;
  }
}

// Opens the owner or barber side and remembers it for the next start.
export async function switchMode(account, mode) {
  try {
    await SecureStore.setItemAsync(key(account), mode);
  } catch {
    // Not remembered; switching still works.
  }
  if (navigationRef.isReady()) navigationRef.reset({ index: 0, routes: [{ name: mode }] });
}
