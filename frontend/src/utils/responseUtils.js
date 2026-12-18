export function messageOf(error, fallback = 'Unable to load data. Please try again.') {
  const body = error?.response?.data;
  if (body?.error?.code === 'OWNER_CONTEXT_REQUIRED') {
    return 'Your salon could not be identified. Contact the salon administrator.';
  }
  if (error?.response?.status === 501) return 'This feature is not available yet.';
  return [body?.error?.message, body?.message, error?.message].find(
    value => typeof value === 'string' && value.trim()
  ) || fallback;
}

export const statusOf = row =>
  String(row?.status?.name || (typeof row?.status === 'string' && row.status) ||
    row?.statusId?.name || '').toUpperCase();
