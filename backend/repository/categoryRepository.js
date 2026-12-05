import Category from "../model/categoryModel.js";

export const findCategoryByIdAndBranch = async (categoryId, branchId) => {
  return await Category.findOne({
    _id: categoryId,
    branchId,
    deletedAt: null,
  });
};

export const findCategoriesByBranchId = async (branchId) => {
  return await Category.find({
    branchId,
    deletedAt: null,
    isActive: true,
  }).sort({ name: 1 }).lean();
};