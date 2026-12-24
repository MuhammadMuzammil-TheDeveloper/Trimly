import * as SecureStore from 'expo-secure-store';
import { setLanguage } from '../utils/barberText';

const KEY = 'barberLanguage';

export async function loadLanguage() {
  try {
    setLanguage(await SecureStore.getItemAsync(KEY));
  } catch {
    // English stays.
  }
}

export async function chooseLanguage(language) {
  setLanguage(language);
  try {
    await SecureStore.setItemAsync(KEY, language);
  } catch {
    // Not remembered; it still changes now.
  }
}
