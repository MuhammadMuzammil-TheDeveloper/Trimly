import Refund from "../model/refundModel.js";

export const createRefund = async (data) => {
  return await Refund.create(data);
};
