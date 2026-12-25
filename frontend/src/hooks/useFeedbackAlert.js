import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import useAuthStore from '../store/useAuthStore';
import useNotificationStore from '../store/useNotificationStore';
import useOwnerSalonStore, { activeSalonId } from '../store/useOwnerSalonStore';
import reviewService from '../services/reviewService';
import { accountOf, idOf } from '../utils/bookingUtils';
import { supports } from '../utils/featureFlags';
import { isOperatingSalon } from '../utils/salonApplication';
import useReviewPage, { isOwner, useReviewSalon } from './useReviewPage';

const LOOKUP_PAGES = 3;
const PAGE_SIZE = 10;
// Alerts already started. Going back, or a remounted screen, must not replay one.
const started = new WeakSet();
const consumed = { feedbackAlert: undefined, branchId: undefined, alertId: undefined, notificationId: undefined, reviewId: undefined };

const refused = status => status === 403 || status === 404;
const listed = (salons, id) => salons.some(row => idOf(row) === id && isOperatingSalon(row));

// The owner's reviews, and the feedback alert that may have opened them. The server decides when a trend deserves an
// alert; here the salon it names is only checked against the owner's own approved list and then shown.
//   phase   checking | open | unavailable | failed
//   lookup  looking | found | missing | failed, only when the alert names a review
export default function useFeedbackAlert(navigation, route) {
  const account = useAuthStore(accountOf);
  const owner = useAuthStore(isOwner);
  const salon = useReviewSalon(owner);
  const [view, setView] = useState(null);
  const [visit, setVisit] = useState(0);
  const run = useRef(null);
  const visits = useRef(0);
  const receipt = useRef(null);

  const params = supports('m7Notices') ? route?.params : undefined;
  const offered = params?.feedbackAlert;
  const mine = view && owner && view.target.account === account ? view : null;
  // The same alert from a second place while it is still opening changes nothing.
  const repeated = !!offered && !!mine && mine.target.notificationId === params.notificationId &&
    mine.target.sentAt === offered.sentAt && (mine.phase === 'checking' || mine.lookup === 'looking');
  const arriving = !!offered && !repeated && !started.has(offered);
  // Until the salon is confirmed nothing is read or shown, least of all another salon's reviews.
  const waiting = arriving || (!!mine && mine.phase !== 'open');
  const page = useReviewPage('owner', waiting ? '' : salon.branchId, PAGE_SIZE, visit);
  const denied = mine?.phase === 'open' && refused(page.status);

  const patch = (id, next) => setView(now => (now?.id === id ? { ...now, ...next } : now));
  const drop = useCallback(() => { run.current = null; setView(null); }, []);
  const live = (id, target) => {
    const auth = useAuthStore.getState();
    return run.current === id && isOwner(auth) && accountOf(auth) === target.account;
  };
  // The list of salons is out of date when the server refuses one of them.
  const refuse = id => { patch(id, { phase: 'unavailable' }); useOwnerSalonStore.getState().load(); };

  const begin = async target => {
    const id = ++visits.current;
    run.current = id;
    setVisit(id);
    setView({ id, target, phase: 'checking', lookup: null, seen: false });
    if (!live(id, target)) return drop();
    const store = useOwnerSalonStore.getState;
    const wanted = () => listed(store().salons, target.branchId);
    // load() joins a read that is already running. A list from earlier gets one more read if the salon is missing.
    const known = store().loaded && !store().loading;
    if (!known) await store().load();
    if (known && !wanted()) await store().load();
    if (!live(id, target)) return;
    if (wanted()) {
      store().select(target.branchId);
      if (activeSalonId(store()) === target.branchId) return patch(id, { phase: 'open' });
    }
    patch(id, { phase: store().loaded || store().errorKind === 'denied' ? 'unavailable' : 'failed' });
  };

  useEffect(() => {
    if (!offered) return;
    navigation.setParams(consumed);
    if (started.has(offered)) return;
    started.add(offered);
    const { branchId, alertId, notificationId, reviewId } = params;
    if (!repeated) begin({ ...offered, branchId, alertId, notificationId, reviewId });
  }, [offered]);

  // Leaving the screen ends the alert and any lookup.
  useFocusEffect(useCallback(() => drop, [drop]));

  // Another account, a lost role, or a salon that is no longer the one selected.
  useEffect(() => {
    if (!view) return;
    if (!mine) drop();
    else if (denied) refuse(view.id);
    else if (view.phase === 'open' && salon.branchId !== view.target.branchId && !salon.loading) {
      if (salon.loaded && listed(salon.salons, view.target.branchId)) drop();
      else patch(view.id, { phase: salon.loaded || salon.errorKind === 'denied' ? 'unavailable' : 'failed' });
    }
  }, [view, mine, denied, salon.branchId, salon.loading, salon.loaded, salon.salons, salon.errorKind]);

  // Looks for exactly the named review in the newest pages. The page on screen is the first of them.
  const look = async (id, target, from, last) => {
    const current = () => live(id, target) && activeSalonId(useOwnerSalonStore.getState()) === target.branchId;
    if (!current()) return;
    patch(id, { lookup: 'looking' });
    let next = from;
    try {
      for (; next <= Math.min(LOOKUP_PAGES, last); next++) {
        const data = await reviewService.list('owner', target.branchId, useAuthStore.getState().token, next, PAGE_SIZE);
        if (!current()) return;
        if (data.reviews.some(row => row._id === target.reviewId)) {
          page.show(next, data);
          return patch(id, { lookup: 'found', page: next });
        }
        last = data.totalPages;
      }
      patch(id, { lookup: 'missing' });
    } catch (error) {
      if (!current()) return;
      if (refused(error?.response?.status)) refuse(id);
      else patch(id, { lookup: 'failed', from: next, last });
    }
  };

  const open = mine?.phase === 'open' && !denied && salon.branchId === mine.target.branchId ? mine : null;
  const highlight = open?.target.reviewId;
  const inView = !!highlight && page.reviews.some(row => row._id === highlight);
  useEffect(() => {
    if (!open || open.seen || !page.data) return;
    patch(open.id, { seen: true });
    if (!highlight) return;
    if (inView) patch(open.id, { lookup: 'found', page: page.page });
    else look(open.id, open.target, 2, page.data.totalPages);
  }, [open, page.data]);

  // Marked once the reviews and the alert are on screen and a named review was found or properly looked for.
  const settled = !!open?.seen && (!highlight || inView || open.lookup === 'found' || open.lookup === 'missing');
  useEffect(() => {
    if (!settled || receipt.current === open.id) return;
    receipt.current = open.id;
    useNotificationStore.getState().markOpened(open.target);
  }, [settled, open?.id]);

  // Without the owner role nothing of any salon stays on this screen. It fills again if the role returns.
  if (!owner) {
    return { page, salon: { ...salon, salons: [], branchId: '', error: '' }, pending: { phase: 'noAccess' }, alert: null };
  }

  const hidden = waiting || denied;
  const phase = arriving ? 'checking' : denied ? 'unavailable' : mine?.phase;
  return {
    page,
    salon: { ...salon,
      branchId: hidden ? '' : salon.branchId,
      select: id => {
        if (id === mine?.target.branchId && ['checking', 'open'].includes(phase)) return;
        drop();
        salon.select(id);
      } },
    pending: hidden ? { phase, retry: () => begin(view.target) } : null,
    alert: open?.seen ? {
      reviewId: highlight,
      salonName: salon.salons.find(row => idOf(row) === open.target.branchId)?.name,
      status: inView ? 'here' : open.lookup, page: open.page,
      retry: () => look(open.id, open.target, open.from, open.last),
      dismiss: drop,
    } : null,
  };
}
