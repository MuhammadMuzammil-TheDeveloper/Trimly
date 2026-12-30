import { useEffect } from 'react';
import { Vibration } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

const BUZZ = [0, 400, 200, 400];
const EVERY = 4000;

// Rings and vibrates for as long as a request waits to be answered.
export default function useRequestAlert(ringingId) {
  useEffect(() => {
    if (!ringingId) return undefined;
    Vibration.vibrate(BUZZ);
    const timer = setInterval(() => Vibration.vibrate(BUZZ), EVERY);
    let player = null;
    try {
      // A build made before the sound module was added vibrates only. Asked first, because
      // loading expo-audio there raises an error screen even inside try.
      if (requireOptionalNativeModule('ExpoAudio')) {
        const { createAudioPlayer, setAudioModeAsync } = require('expo-audio');
        // A phone on silent stays silent.
        setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'duckOthers' }).catch(() => {});
        player = createAudioPlayer(require('../assets/sounds/booking_request.wav'));
        player.loop = true;
        player.play();
      }
    } catch {
      player = null;
    }
    return () => {
      clearInterval(timer);
      Vibration.cancel?.();
      try {
        player?.pause();
        player?.remove();
      } catch { /* Already released. */ }
    };
  }, [ringingId]);
}
