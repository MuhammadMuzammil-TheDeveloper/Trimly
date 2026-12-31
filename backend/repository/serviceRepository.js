import { escapeRegex } from "../utils/escapeRegex.js";
import Service from "../model/serviceModel.js";
import Category from "../model/categoryModel.js";
import mongoose from "mongoose";
import { findAllApprovedBranchObjectIds } from "./branchRepository.js";

// Services of salons that are not approved are not part of discovery.
const approvedSalonsOnly = async () => ({
  branchId: { $in: await findAllApprovedBranchObjectIds() },
});

export const findServicesByBranchId = async (branchId) => {
  return await Service.find({
    branchId,
    isActive: true,
    deletedAt: null,
  })
    .select(
      "branchId categoryId name description price durationMinutes isActive createdAt updatedAt",
    )
    .populate("categoryId", "name description")
    .sort({ name: 1 });
};

// getServiceById()
export const findServiceById = async (branchId, serviceId) => {
  return await Service.findOne({
    _id: serviceId,
    branchId,
    deletedAt: null,
  })
    .select(
      "branchId categoryId name description price durationMinutes isActive createdAt updatedAt",
    )
    .populate("categoryId", "name description");
};

export const findAllActiveServices = async ({ skip = 0, limit = 10 } = {}) => {
  return await Service.find({
    deletedAt: null,
    ...(await approvedSalonsOnly()),
  })
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limit)
    .lean();
};

export const countAllActiveServices = async () => {
  return await Service.countDocuments({
    deletedAt: null,
    ...(await approvedSalonsOnly()),
  });
};

export const countSearchActiveServices = async (searchText) => {
  const escapedSearch = searchText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  return await Service.countDocuments({
    deletedAt: null,
    ...(await approvedSalonsOnly()),
    name: {
      $regex: escapedSearch,
      $options: "i",
    },
  });
};

export const searchActiveServices = async ({
  searchText,
  skip = 0,
  limit = 10,
}) => {
  const escapedSearch = searchText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  return await Service.find({
    deletedAt: null,
    ...(await approvedSalonsOnly()),
    name: {
      $regex: escapedSearch,
      $options: "i",
    },
  })
    .sort({ name: 1, _id: 1 })
    .skip(skip)
    .limit(limit)
    .lean();
};

// ==========================================
// Get Services By Category
// ==========================================

export const findServicesByCategory = async ({
  categoryId,
  skip = 0,
  limit = 10,
}) => {
  return await Service.find({
    categoryId: new mongoose.Types.ObjectId(categoryId),
    deletedAt: null,
    ...(await approvedSalonsOnly()),
  })
    .sort({ name: 1, _id: 1 })
    .skip(skip)
    .limit(limit)
    .lean();
};

// Count services in category
export const countServicesByCategory = async (categoryId) => {
  return await Service.countDocuments({
    categoryId: new mongoose.Types.ObjectId(categoryId),
    deletedAt: null,
    ...(await approvedSalonsOnly()),
  });
};

// ==========================================
// API - Get Service Price
// ==========================================

export const findServicePriceById = async (serviceId) => {
  return await Service.findOne({
    _id: serviceId,
    deletedAt: null,
  })
    .select("name price duration durationMinutes branchId categoryId")
    .lean();
};

export const findServicesByIds = async (serviceIds, branchId) => {
  const services = await Service.find({
    _id: { $in: serviceIds },
    branchId,
    isActive: true,
    deletedAt: null,
  })
    .select("branchId name price durationMinutes isActive")
    .lean();

  return services;
};

export const findActiveService = async (serviceId) => {
  return await Service.findOne({
    _id: serviceId,
    isActive: true,
    deletedAt: null,
  }).lean();
};

export const findServicesByBranchPaginated = async (branchId, options = {}) => {
  const {
    page = 1,
    limit = 10,
    search = "",
    categoryId = null,
    isActive = undefined,
  } = options;

  const skip = (page - 1) * limit;
  const filter = {
    branchId,
    deletedAt: null,
  };

  if (search) {
    filter.name = { $regex: escapeRegex(search), $options: "i" };
  }
  if (categoryId) {
    filter.categoryId = categoryId;
  }
  if (isActive !== undefined) {
    filter.isActive = isActive;
  }

  const [services, total] = await Promise.all([
    Service.find(filter)
      .populate("categoryId", "name")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Service.countDocuments(filter),
  ]);

  return {
    services,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
};

export const createServiceRecord = async (data) => {
  return await Service.create(data);
};

export const findServiceByName = async (branchId, name) => {
  return await Service.findOne({
    branchId,
    name: { $regex: `^${escapeRegex(name)}$`, $options: "i" }, // case-insensitive exact match
    deletedAt: null,
  });
};

export const updateServiceRecord = async (serviceId, updateData) => {
  return await Service.findByIdAndUpdate(
    serviceId,
    { $set: updateData },
    { new: true, runValidators: true },
  );
};

export const softDeleteService = async (serviceId) => {
  return await Service.findByIdAndUpdate(
    serviceId,
    {
      $set: {
        deletedAt: new Date(),
        isActive: false,
      },
    },
    { new: true },
  );
};