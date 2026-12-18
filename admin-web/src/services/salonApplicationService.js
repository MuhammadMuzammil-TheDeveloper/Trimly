import axiosClient from "../api/axiosClient.js";

// Salon applications: one review per salon (backend: /api/admin/salon-applications).
const salonApplicationService = {
  // { applications[], pagination{ page, limit, total, totalPages, hasNextPage, hasPrevPage } }
  async list({ page = 1, limit = 10, status = "PENDING", search = "" } = {}) {
    const params = { page, limit, status };
    if (search.trim()) params.search = search.trim();
    const { data } = await axiosClient.get("/api/admin/salon-applications", { params });
    return data.data;
  },

  async getById(id) {
    const { data } = await axiosClient.get(`/api/admin/salon-applications/${id}`);
    return data.data;
  },

  // `revision` is the version the admin reviewed (from the detail response).
  async approve(id, revision) {
    const { data } = await axiosClient.patch(`/api/admin/salon-applications/${id}/approve`, { revision });
    return data.data;
  },

  async reject(id, revision, rejectionReason) {
    const { data } = await axiosClient.patch(`/api/admin/salon-applications/${id}/reject`, {
      revision,
      rejectionReason,
    });
    return data.data;
  },

  // Private photos need the admin's token, so they are fetched as a blob.
  async photoBlob(contentPath) {
    const { data } = await axiosClient.get(contentPath, { responseType: "blob" });
    return data;
  },
};

export default salonApplicationService;
