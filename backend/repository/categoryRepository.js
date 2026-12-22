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

export const DEFAULT_CATEGORY_NAME = "General";

// Every service needs a category. A salon with none gets a "General" one, created on first use.
export const findOrCreateDefaultCategory = async (branchId) => {
  const find = () => Category.findOne({ branchId, name: DEFAULT_CATEGORY_NAME });
  let category = await find();
  if (!category) {
    try {
      return await Category.create({ branchId, name: DEFAULT_CATEGORY_NAME, description: "Default category" });
    } catch (error) {
      // Two first services at once: the unique (branchId, name) index lets one win.
      if (error?.code !== 11000) throw error;
      category = await find();
    }
  }
  if (category.deletedAt || !category.isActive) {
    category.deletedAt = null;
    category.isActive = true;
    await category.save();
  }
  return category;
};
