import axiosClient from "../api/axiosClient.js";

const adminAuthService = {
  async login(email, password) {
    const { data } = await axiosClient.post("/api/admin/login", { email, password });
    return data.data; // { admin, tokens: { accessToken, refreshToken } }
  },

  // Revokes the refresh token on the server. The access token is a stateless
  // JWT; the app deletes its copy.
  async logout(refreshToken) {
    await axiosClient.post("/api/admin/logout", { refreshToken });
  },

  async verifySession() {
    const { data } = await axiosClient.get("/api/admin/me");
    return data.data;
  },
};

export default adminAuthService;
