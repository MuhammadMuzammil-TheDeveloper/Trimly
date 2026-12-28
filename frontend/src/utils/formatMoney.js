// Display only. Keep each surface's existing prefix and locale.
// Amounts must already be verified by the calling workflow.
export const rupees = value => 'Rs ' + Number(value || 0).toLocaleString('en-PK');
export const pkr = value => 'PKR ' + Number(value || 0).toLocaleString('en-PK');
export const formatAmount = amount => Number(amount || 0).toLocaleString();
export const localRupees = value => 'Rs. ' + formatAmount(value);
