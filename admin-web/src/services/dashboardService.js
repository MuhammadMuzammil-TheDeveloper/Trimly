import axiosClient from "../api/axiosClient.js";
import salonApplicationService from "./salonApplicationService.js";

const dashboardService = {
  // { applications: { draft, pending, approved, rejected }, notStarted, ... }
  async getStats() {
    const { data } = await axiosClient.get("/api/admin/dashboard/stats");
    return data.data;
  },

  // Newest first by submission; every status except drafts.
  async getRecent(limit = 8) {
    const result = await salonApplicationService.list({ page: 1, limit, status: "ALL" });
    return result.applications;
  },

  async getOldestPending(limit = 5) {
    const result = await salonApplicationService.list({ page: 1, limit: 50, status: "PENDING" });
    return [...result.applications]
      .sort((a, b) => new Date(a.submittedAt) - new Date(b.submittedAt))
      .slice(0, limit);
  },
};

export default dashboardService;
