export const API_CONFIG = {
  //BASE_URL: 'http://192.168.4.106:5000',
  // Set EXPO_PUBLIC_API_URL in frontend/.env to point the app at another server.
  BASE_URL: process.env.EXPO_PUBLIC_API_URL || 'http://192.168.100.2:5000',
  TIMEOUT: 10000,
};