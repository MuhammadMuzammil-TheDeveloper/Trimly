import api from './api';

const authService = {
  // REGISTER
  register: async (userData) => {
    const response = await api.post('/auth/register', userData);
    return response.data;
  },

  // LOGIN
  login: async (identifier, password) => {
    const response = await api.post('/auth/login', {
      identifier,
      password,
    });

    return response.data;
  },

  // GET CURRENT USER
  getCurrentUser: async (token) => {
    const response = await api.get('/auth/profile', {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    return response.data.data;
  },

  // FORGOT PASSWORD
  forgotPassword: async (email) => {
    const response = await api.post('/auth/forgot-password', {
      email,
    });

    return response.data;
  },

  // VERIFY OTP
  verifyOtp: async (otpData) => {
    const response = await api.post('/auth/verify-otp', otpData);
    return response.data;
  },

  // RESET PASSWORD
  resetPassword: async (resetData) => {
    const response = await api.post('/auth/reset-password', resetData);
    return response.data;
  },

  // CHANGE EMAIL / PHONE: verified first, once every 15 days.
  requestEmailChange: async (data, token) => {
    const response = await api.post('/auth/change-email/request', data, {
      headers: { Authorization: `Bearer ${token}` },
    });
    return response.data;
  },

  verifyEmailChange: async (data, token) => {
    const response = await api.post('/auth/change-email/verify', data, {
      headers: { Authorization: `Bearer ${token}` },
    });
    return response.data;
  },

  checkPhoneChange: async (data, token) => {
    const response = await api.post('/auth/change-phone/check', data, {
      headers: { Authorization: `Bearer ${token}` },
    });
    return response.data;
  },

  verifyPhoneChange: async (data, token) => {
    const response = await api.post('/auth/change-phone/verify', data, {
      headers: { Authorization: `Bearer ${token}` },
    });
    return response.data;
  },

  // UPDATE PASSWORD
  updatePassword: async (passwordData, token) => {
    const response = await api.patch(
      '/auth/update-password',
      passwordData,
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );
    return response.data;
  },

  // REFRESH TOKEN
  refreshToken: async (refreshToken) => {
    const response = await api.post('/auth/refresh-token', {
      refreshToken,
    });

    return response.data;
  },

  // LOGOUT
  logout: async (token, refreshToken) => {
    const response = await api.post(
      '/auth/logout',
      { refreshToken },
      {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );

    return response.data;
  },
};

export default authService;
