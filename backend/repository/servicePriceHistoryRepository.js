import ServicePriceHistory from "../model/servicePriceHistoryModel.js";

export const createPriceHistoryRecord = async (data) => {
  return await ServicePriceHistory.create(data);
};