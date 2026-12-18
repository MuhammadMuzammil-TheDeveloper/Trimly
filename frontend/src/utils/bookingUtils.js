// Populated documents, scalar ids and missing values.
export function idOf(value) {
  if (typeof value === 'string') return value;
  const id = value?._id ?? value?.id;
  return typeof id === 'string' ? id : '';
}
export const accountOf = state => idOf(state?.user);
