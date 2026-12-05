
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';

// Configure how notifications appear while the app is open
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

const pushNotificationService = {
  // Configure Android notification channel
  configureNotificationChannel: async () => {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'default',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#C18D4E',
      });
    }
  },

  // Request permission and generate Expo push token
  registerForPushNotifications: async () => {
    try {
      if (!Device.isDevice) {
        throw new Error(
          'Push notifications require a physical device.'
        );
      }

      await pushNotificationService.configureNotificationChannel();

      const { status: existingStatus } =
        await Notifications.getPermissionsAsync();

      let finalStatus = existingStatus;

      if (existingStatus !== 'granted') {
        const { status } =
          await Notifications.requestPermissionsAsync();

        finalStatus = status;
      }

      if (finalStatus !== 'granted') {
        throw new Error('Notification permission not granted.');
      }

      const projectId =
        Constants.easConfig?.projectId ||
        Constants.expoConfig?.extra?.eas?.projectId;

      if (!projectId) {
        throw new Error('EAS project ID not found.');
      }

      const tokenData =
        await Notifications.getExpoPushTokenAsync({
          projectId,
        });

      return {
        success: true,
        token: tokenData.data,
      };
    } catch (error) {
      console.error('Push notification registration error:', error);

      return {
        success: false,
        error: error.message || 'Failed to register push notifications.',
      };
    }
  },

  // Listen for notifications received while app is running
  addNotificationReceivedListener: (callback) => {
    return Notifications.addNotificationReceivedListener(callback);
  },

  // Listen when user taps a notification
  addNotificationResponseListener: (callback) => {
    return Notifications.addNotificationResponseReceivedListener(callback);
  },
};

export default pushNotificationService;
