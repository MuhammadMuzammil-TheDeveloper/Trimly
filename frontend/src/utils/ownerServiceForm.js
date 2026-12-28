export const validAmount = (value, min, max) =>
  /^\d+$/.test(value.trim()) && Number(value) >= min && Number(value) <= max;

export const getCategoryName = (category) => {
  if (typeof category === 'string') {
    return category;
  }

  if (category && typeof category === 'object') {
    return category.name || 'Uncategorized';
  }

  return 'Uncategorized';
};

export function serviceErrors({ serviceName, servicePrice, serviceDuration, serviceCategories, serviceCategory }) {
  const errors = {};
  const name = serviceName.trim();

  if (!name) {
    errors.name = 'Service name is required.';
  } else if (name.length < 3 || name.length > 100) {
    errors.name = 'Name must be between 3 and 100 characters.';
  }

  if (!servicePrice.trim()) {
    errors.price = 'Price is required.';
  } else if (!validAmount(servicePrice, 50, 50000)) {
    errors.price = 'Enter a whole price from Rs 50 to Rs 50,000.';
  }

  if (!serviceDuration.trim()) {
    errors.duration = 'Duration is required.';
  } else if (!validAmount(serviceDuration, 5, 240)) {
    errors.duration = 'Enter 5–240 whole minutes.';
  }

  // With no categories set up, the service goes under the default "General" category.
  if (serviceCategories.length && !serviceCategories.some(c => c._id === serviceCategory)) {
    errors.category = 'Select a valid category.';
  }
  return errors;
}
