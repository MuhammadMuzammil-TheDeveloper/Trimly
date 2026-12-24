import axiosClient from "../api/axiosClient.js";
import salonApplicationService from "./salonApplicationService.js";

const dashboardService = {
  // { applications: { draft, pending, approved, rejected }, notStarted, ... }
  async getStats() {
    const { data } = await axiosClient.get("/api/admin/dashboard/stats");
    return data.data;
  },

  // Latest activity first: the decision time when decided, otherwise the submission time.
  async getRecent(limit = 8) {
    const result = await salonApplicationService.list({ page: 1, limit: 50, status: "ALL" });
    const activityAt = (a) => new Date(a.reviewedAt || a.submittedAt).getTime();
    return [...result.applications].sort((a, b) => activityAt(b) - activityAt(a)).slice(0, limit);
  },

  async getOldestPending(limit = 5) {
    const result = await salonApplicationService.list({ page: 1, limit: 50, status: "PENDING" });
    return [...result.applications]
      .sort((a, b) => new Date(a.submittedAt) - new Date(b.submittedAt))
      .slice(0, limit);
  },
};

export default dashboardService;
