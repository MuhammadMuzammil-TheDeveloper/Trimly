import { useEffect, useRef, useState } from 'react';
import bookingService from '../services/bookingService';
import { getLoyaltySummary } from '../services/loyaltyService';
import useAuthStore from '../store/useAuthStore';
import { accountOf } from '../utils/bookingUtils';
import { MARGIN, QUOTE_CODES, quoteLive, quoteMessage, readQuote, selectionKey, stepPoints } from '../utils/redemption';

const NO_CHECK = { key: '', quote: null, checking: false, error: '' };
const NO_SUMMARY = { account: '', redeemable: null, balance: null, error: '' };
const EXPIRED = 'The points discount expired. Check it again before booking.';

// P4-31: optional points on the booking review. A quote is only used for the exact
// selection, points and account it was made for, and only while it is still valid.
export default function useRedemption({ enabled, barberProfileId, serviceIds, date, startTime }) {
  const account = useAuthStore(accountOf);
  const [picked, setPicked] = useState({ account: '', points: 0 });
  const [summary, setSummary] = useState(NO_SUMMARY);
  const [check, setCheck] = useState(NO_CHECK);
  const [version, setVersion] = useState(0);
  const sequence = useRef(0);
  const pending = useRef(0);

  const points = enabled && picked.account === account ? picked.points : 0;
  const key = selectionKey({ account, barberProfileId, serviceIds, date, startTime, points, enabled });
  const { quote, checking, error } = check.key === key ? check : NO_CHECK;
  const mine = enabled && summary.account === account ? summary : NO_SUMMARY;

  // Forget the quote, its error and any check still on its way.
  const drop = () => {
    sequence.current++;
    pending.current = 0;
    setCheck(NO_CHECK);
  };

  // Nothing chosen by one account, or before points became unavailable, carries over.
  useEffect(() => { setPicked({ account, points: 0 }); }, [account, enabled]);

  // Returning to an earlier selection needs a new quote too, so the old one is removed, not hidden.
  useEffect(() => { drop(); }, [key]);

  useEffect(() => {
    setSummary({ ...NO_SUMMARY, account });
    if (!enabled || !account) return undefined;
    let active = true;
    const current = () => active && accountOf(useAuthStore.getState()) === account;
    const failed = () => {
      if (current()) setSummary({ ...NO_SUMMARY, account, error: 'Your points could not be loaded.' });
    };
    getLoyaltySummary(useAuthStore.getState().token).then(data => {
      if (data.redeemablePoints === null) failed();
      else if (current()) setSummary({ account, redeemable: data.redeemablePoints, balance: data.balance, error: '' });
    }).catch(failed);
    return () => { active = false; };
  }, [enabled, account, version]);

  // Stop showing a discount once it is too late to use it.
  useEffect(() => {
    if (!quote) return undefined;
    const timer = setTimeout(() => setCheck(value => value.quote === quote ? { ...NO_CHECK, key, error: EXPIRED } : value),
      Math.max(0, quote.expiresAt - MARGIN - Date.now()));
    return () => clearTimeout(timer);
  }, [quote]);

  const reload = () => setVersion(n => n + 1);

  const change = delta => {
    drop();
    setPicked(value => ({ account, points: stepPoints(value.account === account ? value.points : 0, delta, mine.redeemable) }));
  };

  const clear = () => {
    drop();
    setPicked({ account, points: 0 });
  };

  // Asks the server for a quote. Resolves with the error code of a refusal.
  const runCheck = async () => {
    if (!enabled || !points || pending.current) return null;
    const request = ++sequence.current;
    pending.current = request;
    const current = () => request === sequence.current && accountOf(useAuthStore.getState()) === account;
    setCheck({ ...NO_CHECK, key, checking: true });
    try {
      const data = await bookingService.getBookingQuote({ barberProfileId, serviceIds, date, startTime, redeemPoints: points },
        useAuthStore.getState().token);
      if (!current()) return null;
      const read = readQuote(data, points);
      setCheck({ ...NO_CHECK, key, quote: read, error: read ? '' : 'The discount could not be confirmed. Check it again.' });
      return null;
    } catch (failure) {
      if (!current()) return null;
      const code = failure.response?.data?.error?.code || null;
      setCheck({ ...NO_CHECK, key, error: quoteMessage(failure) });
      if (code === 'INSUFFICIENT_POINTS') reload();
      return code;
    } finally {
      if (pending.current === request) pending.current = 0;
    }
  };

  // The quote to send with the create request, or why booking must wait.
  const forBooking = () => {
    if (!points) return { ok: true, quote: null };
    if (!quote) return { ok: false, message: 'Check the points discount first, or remove the points.' };
    if (!quoteLive(quote)) {
      setCheck({ ...NO_CHECK, key, error: EXPIRED });
      return { ok: false, message: EXPIRED };
    }
    return { ok: true, quote };
  };

  // A refused booking that was about the points: the quote is dropped, the chosen points stay.
  const refused = (code, message) => {
    if (!QUOTE_CODES.includes(code)) return false;
    drop();
    setCheck({ ...NO_CHECK, key, error: message || 'Check the points discount again.' });
    if (code === 'INSUFFICIENT_POINTS') reload();
    return true;
  };

  return {
    points,
    redeemable: mine.redeemable,
    balance: mine.balance,
    summaryError: mine.error,
    quote,
    checking,
    error,
    change,
    check: runCheck,
    clear,
    reload,
    forBooking,
    refused,
  };
}
