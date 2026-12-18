// Accounts whose last booking submission got no answer. Kept while the app runs,
// so leaving and reopening the review screen cannot submit a second time blindly.
const unconfirmed = new Set();

export const markUnconfirmed = account => { if (account) unconfirmed.add(account); };
export const hasUnconfirmed = account => unconfirmed.has(account);
export const clearUnconfirmed = account => { unconfirmed.delete(account); };
