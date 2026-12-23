// Customer cancellation rules, read from the server's own answers. The app never
// decides who loses money: it shows what the preview and the saved result say.

export const CANCELLABLE = ['PENDING', 'PENDING_BARBER', 'PENDING_CUSTOMER', 'PENDING_BARBER_APPROVAL', 'CONFIRMED'];
export const REASON_MAX = 500;

export const cancellableStatus = status => CANCELLABLE.includes(String(status || '').toUpperCase());

export const cleanReason = value => (typeof value === 'string' ? value.trim() : '');
export const reasonOk = value => {
  const text = cleanReason(value);
  return text.length >= 1 && text.length <= REASON_MAX;
};

// Amounts are compared in paisa. A missing or invalid amount is never read as zero.
const valid = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const paisa = value => Math.round(value * 100);
const equal = (a, b) => paisa(a) === paisa(b);
const money = value => 'Rs. ' + value;
const flag = value => typeof value === 'boolean';

// The server returns a code for every refusal. Show its words, with a plain fallback.
const REFUSED = {
  ALREADY_CANCELLED: 'This booking is already cancelled.',
  ALREADY_COMPLETED: 'A completed booking cannot be cancelled.',
  ALREADY_STARTED: 'The appointment has already started.',
  RESCHEDULE_PENDING: 'The barber proposed a new time. Accept or reject it first.',
  INVALID_STATE: 'This booking cannot be cancelled right now.',
};
export const refusalText = (code, fallback) =>
  REFUSED[code] || (typeof fallback === 'string' && fallback.trim()) || REFUSED.INVALID_STATE;

// Checks that both answers describe the same booking and the same outcome. They come
// from one server rule, so any disagreement or missing field means nothing is confirmed.
export function readPreview(id, eligibility, estimate) {
  const a = eligibility, b = estimate;
  if (!a || !b || a.bookingId !== id || b.bookingId !== id) return null;
  if (typeof a.status !== 'string' || !a.status || a.status !== b.bookingStatus || b.currency !== 'PKR') return null;
  if (![a.eligible, a.depositPaid, a.forfeitsDeposit, a.refundsDeposit, a.isLateCancel].every(flag) ||
      a.eligible !== b.cancellationEligible || a.depositPaid !== b.depositPaid ||
      a.isLateCancel !== b.isLateCancel || (a.code ?? null) !== (b.code ?? null)) return null;

  // A refused cancellation costs nothing. An allowed one keeps or refunds a paid deposit, never both.
  const { eligible, depositPaid, forfeitsDeposit: forfeits, refundsDeposit: refunds, isLateCancel: late } = a;
  if (forfeits && refunds) return null;
  if ((forfeits || refunds) !== (eligible && depositPaid)) return null;
  if (late && (!eligible || refunds)) return null;
  if (eligible && !cancellableStatus(a.status)) return null;

  const { totalAmount, depositAmount, forfeitedAmount, estimatedRefundAmount } = b;
  if (![totalAmount, depositAmount, forfeitedAmount, estimatedRefundAmount].every(valid) ||
      paisa(depositAmount) > paisa(totalAmount) ||
      !equal(forfeitedAmount, forfeits ? depositAmount : 0) ||
      !equal(estimatedRefundAmount, refunds ? depositAmount : 0) ||
      b.refundPercentage !== (refunds ? 100 : 0)) return null;

  return {
    status: a.status,
    eligible,
    code: a.code || null,
    reason: a.reason || '',
    depositPaid,
    forfeits,
    refunds,
    late,
    deposit: depositAmount,
  };
}

// Whether two previews promise the customer the same thing.
export const sameTerms = (a, b) => !!a && !!b && equal(a.deposit, b.deposit) &&
  ['status', 'eligible', 'depositPaid', 'forfeits', 'refunds', 'late'].every(field => a[field] === b[field]);

// Words for the confirmation panel, before anything is cancelled.
export function previewText(preview) {
  if (!preview?.eligible) return refusalText(preview?.code, preview?.reason);
  if (preview.refunds) {
    return 'The salon changed your barber, so cancelling now refunds your deposit of ' +
      money(preview.deposit) + '. The refund is recorded first and stays pending until it is processed.';
  }
  if (preview.forfeits) {
    return 'Your deposit of ' + money(preview.deposit) +
      ' is not refunded if you cancel.' + (preview.late ? ' This is a late cancellation.' : '');
  }
  return 'You have not paid a deposit yet, so nothing is charged.';
}

// The money outcome of a saved cancellation, or null when the reply does not state one clearly.
function outcome(result) {
  if (!result || ![result.depositForfeited, result.depositRefunded, result.isLateCancel].every(flag) ||
      !valid(result.forfeitedAmount) || !valid(result.refundedAmount) ||
      (result.depositForfeited && result.depositRefunded) ||
      (!result.depositForfeited && paisa(result.forfeitedAmount) !== 0) ||
      (!result.depositRefunded && paisa(result.refundedAmount) !== 0)) return null;
  return result.depositForfeited ? 'FORFEITED' : result.depositRefunded ? 'REFUND' : 'NONE';
}

// Words after the server saved the cancellation. Based only on its response.
export function resultText(result) {
  switch (outcome(result)) {
    case 'FORFEITED': return 'Booking cancelled. Your deposit of ' + money(result.forfeitedAmount) + ' is not refunded.';
    case 'REFUND': return 'Booking cancelled. A refund of ' + money(result.refundedAmount) +
      ' was recorded and is pending. It can take time to process.';
    case 'NONE': return 'Booking cancelled. Nothing was charged.';
    default: return 'Check My Bookings for the result and your deposit.';
  }
}

// A saved cancellation must name the same booking and match the terms the customer confirmed.
export function cancelVerified(id, result, preview) {
  if (!result || !preview?.eligible || result.bookingId !== id || result.status !== 'CANCELLED') return false;
  const expected = preview.forfeits ? 'FORFEITED' : preview.refunds ? 'REFUND' : 'NONE';
  return outcome(result) === expected && result.isLateCancel === preview.late &&
    equal(result.forfeitedAmount, preview.forfeits ? preview.deposit : 0) &&
    equal(result.refundedAmount, preview.refunds ? preview.deposit : 0);
}

// What a failed cancel request means. A refusal was not saved. Only a problem with the
// request itself can be corrected and sent again; anything else may already be saved.
export function failureKind(error) {
  const status = error?.response?.status;
  if (!(status >= 400 && status < 500) || status === 408) return 'UNCERTAIN';
  return [400, 422, 429].includes(status) ? 'RETRY' : 'REFUSED';
}

// Refund state shown on a cancelled booking. Null means show nothing.
export function refundLine(row, id) {
  if (!row || row.bookingId !== id) return null;
  const amount = valid(row.refundAmount) ? money(row.refundAmount) + ' ' : '';
  switch (row.refundStatus) {
    case 'PENDING': return 'Refund ' + amount + 'recorded. Waiting to be processed.';
    case 'PROCESSED': return 'Refund ' + amount + 'marked as processed.';
    case 'NOT_REFUNDABLE': return 'Deposit ' + (valid(row.forfeitedAmount) ? money(row.forfeitedAmount) + ' ' : '') + 'was not refunded because you cancelled.';
    default: return null;
  }
}
