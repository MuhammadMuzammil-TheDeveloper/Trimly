import Status from "../model/statusModel.js";

export const findStatusByName = async (name, type) => {
  return await Status.findOne({ name, type, deletedAt: null }).lean();
};

export const findStatusesByNameArray = async (names, type) => {
  return await Status.find({
    name: { $in: names },
    type,
    deletedAt: null,
  })
    .select("_id")
    .lean();
};