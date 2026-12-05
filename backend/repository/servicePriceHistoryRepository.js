import ServicePriceHistory from "../model/servicePriceHistoryModel.js";

export const createPriceHistoryRecord = async (data) => {
  return await ServicePriceHistory.create(data);
};

export const findPriceHistoryByServiceId = async (
  serviceId,
  { page = 1, limit = 10 } = {},
) => {
  const skip = (page - 1) * limit;

  const [history, total] = await Promise.all([
    ServicePriceHistory.find({ serviceId })
      .populate("changedBy", "name email") // Owner ki detail
      .sort({ createdAt: -1 }) // Latest change pehle
      .skip(skip)
      .limit(limit)
      .lean(),
    ServicePriceHistory.countDocuments({ serviceId }),
  ]);

  return {
    history,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
};