import api from './api';

const path = '/api/customer/me/loyalty';
const limit = 10;
const count = value => Number.isSafeInteger(value) && value >= 0;
const validDate = value => typeof value === 'string' && Number.isFinite(Date.parse(value));

async function read(token, url, params) {
  if (!token) throw new Error('Sign in to see your points.');
  const { data: body } = await api.get(url, {
    headers: { Authorization: 'Bearer ' + token },
    ...(params ? { params } : {}),
  });
  if (body?.success !== true || !body.data) {
    throw new Error(body?.error?.message || body?.message || 'Rewards are currently unavailable.');
  }
  return body.data;
}

export async function getLoyaltySummary(token) {
  const { balance, completedCount, visitsUntilBonus, nextExpiryAt, redeemablePoints } = await read(token, path);
  if (!Number.isSafeInteger(balance) || !count(completedCount) || !count(visitsUntilBonus)) {
    throw new Error('Unable to verify your points balance.');
  }
  // Existing customers may have a cached opening balance before their first ledger entry.
  return { balance, completedCount, visitsUntilBonus, nextExpiryAt: validDate(nextExpiryAt) ? nextExpiryAt : null,
    // Spendable now, in whole blocks (null from an older server).
    redeemablePoints: count(redeemablePoints) && redeemablePoints <= Math.max(0, balance) ? redeemablePoints : null };
}

const labels = { EARN: 'Visit completed', ADJUST: 'Points adjustment', EXPIRE: 'Points expired', REDEEM: 'Points used' };

export async function getLoyaltyHistory(token, page) {
  if (!count(page) || !page) throw new Error('Invalid history page.');
  const result = await read(token, path + '/history', { page, limit });
  const { items, total, totalPages } = result;
  if (result.page !== page || result.limit !== limit || !count(total) ||
      totalPages !== Math.ceil(total / limit) || !Array.isArray(items) ||
      items.length !== Math.min(limit, Math.max(0, total - (page - 1) * limit))) {
    throw new Error('Unable to verify your points history.');
  }
  const ids = new Set();
  const rows = items.map(entry => {
    const { _id, points, balanceAfter, reason, type, createdAt } = entry || {};
    if (typeof _id !== 'string' || !_id.trim() || ids.has(_id) ||
        !Number.isSafeInteger(points) || !Number.isSafeInteger(balanceAfter)) {
      throw new Error('Unable to verify your points history.');
    }
    ids.add(_id);
    const title = typeof reason === 'string' && reason.trim();
    return { id: _id, points, balanceAfter, createdAt: validDate(createdAt) ? createdAt : null,
      title: title || (Object.prototype.hasOwnProperty.call(labels, type) ? labels[type] : 'Points activity') };
  });
  return { items: rows, totalPages };
}
