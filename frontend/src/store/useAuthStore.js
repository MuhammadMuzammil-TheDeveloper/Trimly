import { create } from 'zustand';
import * as SecureStore from 'expo-secure-store';
import {
  connectBarberSocket,
  disconnectBarberSocket,
} from '../services/barberSocket';
import authService from '../services/authService';
import customerProfileService from '../services/customerProfileService';
import { setAuthRefreshHandlers } from '../services/api';
import { isUnreachable, untilReachable } from '../services/connection';

const getResponseData = (response) => {
  return response?.data?.data ?? response?.data ?? response;
};
import { Platform } from 'react-native';
import notificationService from '../services/notificationService';
import pushNotificationService from '../services/pushNotificationService';

// Serialize device binding across logout and sign-in. The Expo address and
// the session JWT have different jobs and different lifetimes.
let generation = 0;
let deviceWrites = Promise.resolve();
const scheduleDeviceWrite = task => {
  deviceWrites = deviceWrites.then(task).catch(() => {
    console.warn('Device registration update could not be confirmed.');
  });
  return deviceWrites;
};

const registerDevicePushToken = async () => {
  const current = ++generation;
  if (!['android', 'ios'].includes(Platform.OS)) return;
  try {
    const result = await pushNotificationService.registerForPushNotifications();
    if (!result?.success || !result.token || current !== generation) return;
    await scheduleDeviceWrite(async () => {
      const previous = await SecureStore.getItemAsync('expoPushToken');
      const auth = useAuthStore.getState();
      if (current !== generation || !auth.token || !auth.isAuthenticated) return;
      const reply = await notificationService.registerPushToken(result.token, Platform.OS, auth.token);
      if (reply?.success !== true) throw new Error('Registration unconfirmed');
      if (current !== generation) {
        await notificationService.removePushToken(result.token, auth.token);
        return;
      }
      await SecureStore.setItemAsync('expoPushToken', result.token);
      if (previous && previous !== result.token) {
        await notificationService.removePushToken(previous, auth.token);
      }
    });
  } catch {
    console.warn('Could not obtain a device address.');
  }
};

const unregisterDevice = token => {
  ++generation;
  return scheduleDeviceWrite(async () => {
    const saved = await SecureStore.getItemAsync('expoPushToken');
    if (!saved) return;
    try {
      if (token) await notificationService.removePushToken(saved, token);
    } finally {
      await SecureStore.deleteItemAsync('expoPushToken');
    }
  });
};

const useAuthStore = create((set, get) => ({
  user: null,
  token: null,
  isAuthenticated: false,
  isLoading: false,
  isInitializing: true,
  profileLoading: false,

  // LOGIN
  login: async (identifier, password) => {
    try {
      set({ isLoading: true });

      const response = await authService.login(identifier, password);
      const { user, tokens } = getResponseData(response);

      const accessToken = tokens?.accessToken;
      const refreshToken = tokens?.refreshToken;

      if (!accessToken) {
        throw new Error('Access token not received.');
      }

      await SecureStore.setItemAsync('authToken', accessToken);

      if (refreshToken) {
        await SecureStore.setItemAsync('refreshToken', refreshToken);
      } else {
        await SecureStore.deleteItemAsync('refreshToken');
      }

      set({
        user,
        token: accessToken,
        isAuthenticated: true,
      });

      connectBarberSocket(accessToken);
      registerDevicePushToken();
      return { success: true, user };
    } catch (error) {
      return {
        success: false,
        error:
          error.response?.data?.error?.message ||
          error.response?.data?.message ||
          error.message ||
          'Login failed.',
      };
    } finally {
      set({ isLoading: false });
    }
  },

  // REGISTER
  register: async (userData) => {
    try {
      set({ isLoading: true });

      const response = await authService.register(userData);
      const result = getResponseData(response);

      return {
        success: true,
        user: result.user ?? result,
      };
    } catch (error) {
      return {
        success: false,
        error:
          error.response?.data?.error?.message ||
          error.response?.data?.message ||
          error.message ||
          'Registration failed.',
      };
    } finally {
      set({ isLoading: false });
    }
  },
  // REGISTER WITH PHONE OTP
  registerWithOtp: async (idToken, userData) => {
    try {
      set({ isLoading: true });
      const { phone, ...registrationData } = userData;
      const payload = {
        idToken,
        ...registrationData,
      };
      console.log('OTP payload keys:', Object.keys(payload));
      console.log(
        'Does payload contain phone?',
        Object.prototype.hasOwnProperty.call(payload, 'phone')
      );
      await authService.verifyOtp(payload);

      const loginResponse = await authService.login(
        userData.email,
        userData.password
      );

      const { user, tokens } = getResponseData(loginResponse);

      const accessToken = tokens?.accessToken;
      const refreshToken = tokens?.refreshToken;

      if (!accessToken) {
        throw new Error('Access token not received.');
      }

      await SecureStore.setItemAsync('authToken', accessToken);

      if (refreshToken) {
        await SecureStore.setItemAsync('refreshToken', refreshToken);
      } else {
        await SecureStore.deleteItemAsync('refreshToken');
      }

      // Step 4: Update authentication state
      set({
        user,
        token: accessToken,
        isAuthenticated: true,
      });
      connectBarberSocket(accessToken);
      registerDevicePushToken();
      return { success: true, user };

    } catch (error) {
      return {
        success: false,
        error:
          error.response?.data?.error?.message ||
          error.response?.data?.message ||
          error.message ||
          'OTP registration failed.',
      };
    } finally {
      set({ isLoading: false });
    }
  },
  // RESTORE SESSION
  restoreSession: async () => {
    let retrying = false;
    try {
      let token = await SecureStore.getItemAsync('authToken');

      if (!token) return;

      let user;

      try {
        user = await authService.getCurrentUser(token);
      } catch (error) {
        // Refresh only when access token has expired
        if (error.response?.status !== 401) {
          throw error;
        }

        const refreshResult = await get().refreshSession();

        if (!refreshResult.success) {
          throw refreshResult.unreachable ? { unreachable: true } : error;
        }

        token = refreshResult.token;

        // Fetch profile using new access token
        user = await authService.getCurrentUser(token);
      }

      set({
        token,
        user,
        isAuthenticated: true,
      });

      connectBarberSocket(token);
      registerDevicePushToken();

    } catch (error) {
      // Offline or server down: keep the saved login and try again.
      if (isUnreachable(error)) {
        retrying = true;
        await untilReachable();
        return get().restoreSession();
      }

      console.log('Session restoration failed:', error);

      await SecureStore.deleteItemAsync('authToken');
      await SecureStore.deleteItemAsync('refreshToken');

      disconnectBarberSocket();

      set({
        user: null,
        token: null,
        isAuthenticated: false,
      });
    } finally {
      // While waiting to retry, the app stays on its loading screen.
      if (!retrying) set({ isInitializing: false });
    }
  },

  // FETCH CUSTOMER PROFILE
  fetchCustomerProfile: async () => {
    const token = get().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    try {
      set({ profileLoading: true });

      const profile = await customerProfileService.getMyProfile(token);

      set((state) => ({
        user: {
          ...state.user,
          ...profile,
        },
      }));

      return { success: true, profile };
    } catch (error) {
      return {
        success: false,
        error:
          error.response?.data?.error?.message ||
          error.response?.data?.message ||
          error.message ||
          'Unable to fetch profile.',
      };
    } finally {
      set({ profileLoading: false });
    }
  },

  // UPDATE USER IN LOCAL STATE
  updateUser: (updatedData) => {
    set((state) => ({
      user: {
        ...state.user,
        ...updatedData,
      },
    }));
  },

  // LOGOUT
  // LOGOUT
  logout: async () => {
    const token = get().token;

    try {
      await unregisterDevice(token);

      if (token) {
        // Backend needs the refresh token to revoke the session.
        const refreshToken = await SecureStore.getItemAsync('refreshToken');
        await authService.logout(token, refreshToken);
      }
    } catch (error) {
      console.log('Backend logout failed:', error.message);
    } finally {
      await SecureStore.deleteItemAsync('authToken');
      await SecureStore.deleteItemAsync('refreshToken');

      disconnectBarberSocket();

      set({
        user: null,
        token: null,
        isAuthenticated: false,
        isLoading: false,
        profileLoading: false,
      });
    }
  },

  // UPDATE PASSWORD
  updatePassword: async (passwordData) => {
    const token = get().token;

    if (!token) {
      return {
        success: false,
        error: 'Authentication token not found.',
      };
    }

    // Accept either a plain string or an object like { newPassword }
    const payload =
      typeof passwordData === 'string'
        ? { newPassword: passwordData }
        : passwordData;

    try {
      set({ isLoading: true });

      await authService.updatePassword(payload, token);

      return {
        success: true,
        message: 'Password updated successfully.',
      };
    } catch (error) {
      return {
        success: false,
        error:
          error.response?.data?.error?.message ||
          error.response?.data?.message ||
          error.message ||
          'Password update failed.',
      };
    } finally {
      set({ isLoading: false });
    }
  },
  refreshSession: async () => {
    try {
      const refreshToken = await SecureStore.getItemAsync('refreshToken');

      if (!refreshToken) {
        throw new Error('Refresh token not found.');
      }

      const response = await authService.refreshToken(refreshToken);
      const result = getResponseData(response);

      const tokens = result.tokens ?? result;
      const newAccessToken = tokens.accessToken;
      const newRefreshToken = tokens.refreshToken;

      if (!newAccessToken) {
        throw new Error('New access token not received.');
      }

      await SecureStore.setItemAsync('authToken', newAccessToken);

      if (newRefreshToken) {
        await SecureStore.setItemAsync('refreshToken', newRefreshToken);
      }

      set({
        token: newAccessToken,
      });
      if (get().isAuthenticated) connectBarberSocket(newAccessToken);

      return {
        success: true,
        token: newAccessToken,
      };
    } catch (error) {
      return {
        success: false,
        unreachable: isUnreachable(error),
        error:
          error.response?.data?.message ||
          error.message ||
          'Session refresh failed.',
      };
    }
  },
}));

// Connect Axios interceptor with Zustand authentication store
setAuthRefreshHandlers({
  refresh: async () => {
    const result = await useAuthStore.getState().refreshSession();

    if (!result.success) {
      const error = new Error(result.error || 'Session refresh failed.');
      error.unreachable = result.unreachable;
      throw error;
    }

    return result.token;
  },

  onFailure: async () => {
    await useAuthStore.getState().logout();
  },
});

export default useAuthStore;
