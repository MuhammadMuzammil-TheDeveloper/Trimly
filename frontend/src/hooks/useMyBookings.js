import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { reviewAction } from '../services/reviewService';
import { findVisit } from '../services/reviewRequest';
import useAuthStore from '../store/useAuthStore';
import useNotificationStore from '../store/useNotificationStore';
import bookingService from '../services/bookingService';
import { accountId } from '../utils/noticeRoute';
import { getBarberSocket } from '../services/barberSocket';

// Review requests already opened. A remounted screen must not open one again.
const openedRequests = new WeakSet();

// Verified answers. A create request counts once its editor is on screen.
const settled = ['edit', 'locked', 'closed', 'refused', 'notDone', 'missing'];
const idOfRow = row => row?._id || row?.bookingId;

export default function useMyBookings({ account, route }) {
  const token = useAuthStore((state) => state.token);
  const signedIn = !!token;

  const sequence = useRef(0);
  const [activeTab, setActiveTab] = useState('upcoming');
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshingBookingId, setRefreshingBookingId] = useState(null);
  const [error, setError] = useState('');
  const navigation = useNavigation();
  const [target, setTarget] = useState(null);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);

  // The visit a review request asked for: { notice, outcome, booking }.
  const [asked, setAsked] = useState(null);
  const search = useRef(0);
  // Past pages being read or just read, by page. The list and the search for a visit share them.
  const pastReads = useRef(new Map());
  const forget = unwanted => pastReads.current.forEach((read, key) => {
    if (unwanted(read)) pastReads.current.delete(key);
  });

  const dropRequest = useCallback(() => {
    search.current++;
    forget(read => read.done || !read.listed);
    setAsked(null);
  }, []);

  const readPast = (wanted, token) => {
    const known = pastReads.current.get(wanted);
    if (known) return known.reply;
    const read = { reply: bookingService.getPastBookings(token, wanted) };
    const done = () => { read.done = true; };
    read.reply.then(done, done);
    pastReads.current.set(wanted, read);
    return read.reply;
  };

  // Reads the visit again. Only the newest request may answer, and only for the same signed-in customer.
  // booking is shown meanwhile, and kept if the check fails.
  const checkVisit = async (notice, { open = false, booking = null } = {}) => {
    const mine = ++search.current;
    const allowed = () => {
      const { token, user } = useAuthStore.getState();
      return !!token && accountId(user) === account && !!user.roles?.includes('CUSTOMER');
    };
    const live = () => search.current === mine && allowed();
    // A page that arrived before this check may be out of date. One still on its way is not.
    forget(read => read.done);
    setAsked({ notice, outcome: 'loading', booking });
    let result;
    try {
      result = await findVisit(notice, readPast, live);
    } catch {
      result = { outcome: 'failed' };
    }
    if (search.current !== mine) return;
    if (!allowed()) {
      setAsked(null);
      return;
    }
    setAsked({ notice, outcome: result.outcome,
      booking: result.booking || (result.outcome === 'failed' ? booking : null) });
    // A review the customer opened in the meantime stays as it is.
    if (open && result.outcome === 'create') setTarget(current => current ?? { ...result.booking, requested: true });
  };

  const request = route?.params?.openReview === true ? route.params.reviewNotice : null;
  useEffect(() => {
    if (!request || openedRequests.has(request)) return;
    openedRequests.add(request);
    // Consumed here, so coming back to this tab does not open it again.
    navigation.setParams({ focusBookingId: undefined, tab: undefined, openReview: undefined, reviewNotice: undefined });
    if (request.account !== account || request.bookingId !== route.params.focusBookingId) return;
    changeList('past');
    checkVisit(request, { open: true });
  }, [request, account]);

  // Leaving the tab ends the request: a late answer must not open an editor over another screen.
  useFocusEffect(useCallback(() => dropRequest, [dropRequest]));

  const targetId = idOfRow(target);
  useEffect(() => {
    if (!asked) return;
    const { notice, outcome } = asked;
    if (settled.includes(outcome) || (outcome === 'create' && targetId === notice.bookingId)) {
      useNotificationStore.getState().markOpened(notice);
    }
  }, [asked, targetId]);

  // The list and the requested visit, without opening its editor again.
  const askedId = asked?.notice.bookingId;
  const refreshVisits = (booking = asked?.booking) => {
    fetchBookings(true);
    if (asked) checkVisit(asked.notice, { booking });
  };

  const changeList = (tab, nextPage = 1) => {
    dropRequest();
    if (tab === activeTab && nextPage === page) return;
    sequence.current++;
    setBookings([]);
    setLoading(true);
    setPages(0);
    setPage(nextPage);
    setActiveTab(tab);
  };

  // FETCH BOOKINGS
  const fetchBookings = useCallback(async (isRefresh = false) => {
    const reading = ++sequence.current;
    const current = () => sequence.current === reading && accountId(useAuthStore.getState().user) === account;
    // Read here, so a refreshed token does not reload the list and close an open cancel panel.
    const token = useAuthStore.getState().token;
    if (!signedIn || !token) {
      setBookings([]);
      setError('Please sign in to view your bookings.');
      setLoading(false);
      setRefreshing(false);
      return;
    }

    forget(read => read.done && (isRefresh || read.listed));
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }

    try {
      const reply = activeTab === 'upcoming' ? bookingService.getUpcomingBookings(token) : readPast(page, token);
      if (activeTab === 'past') pastReads.current.get(page).listed = true;
      const response = await reply;

      const bookingList = (Array.isArray(response)
        ? response
        : Array.isArray(response?.bookings)
          ? response.bookings
          : Array.isArray(response?.data?.bookings)
            ? response.data.bookings
            : []).filter(row => row && typeof row === 'object' && !Array.isArray(row));

      if (!current()) return;
      if (activeTab === 'past') {
        if (!Array.isArray(response) && !Array.isArray(response?.bookings) && !Array.isArray(response?.data?.bookings)) {
          throw new Error('Unexpected bookings response.');
        }
        const count = response?.totalPages ?? response?.data?.totalPages;
        const last = Number.isSafeInteger(count) ? Math.max(1, count) : 1;
        if (page > last) {
          setPage(last);
          return;
        }
        setPages(last);
        // While the editor is open, a refresh can reveal an edit from another device.
        setTarget(open => {
          if (!open) return null;
          const latest = bookingList.find(row => idOfRow(row) === idOfRow(open));
          // A requested visit was read on its own and may be on another page.
          if (!latest && open.requested) return open;
          return latest && reviewAction(latest) === reviewAction(open) &&
            latest.review?._id === open.review?._id &&
            latest.review?.updatedAt === open.review?.updatedAt ? open : { ...open, changed: true };
        });
      }
      setBookings(bookingList);
      setError('');
    } catch (err) {
      if (!current()) return;
      setError(
        err.response?.data?.message ||
        'Unable to load your bookings. Please try again.'
      );
    } finally {
      if (current()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [account, activeTab, page, signedIn]);

  useFocusEffect(
    useCallback(() => {
      fetchBookings();
      const socket = getBarberSocket();
      let timer;
      const refresh = () => {
        clearTimeout(timer);
        timer = setTimeout(() => fetchBookings(true), 150);
      };
      const onNotice = event => {
        if (event?.success === true && event.data?.userId === account && event.data?.bookingId) refresh();
      };
      socket?.on('new_notification', onNotice);
      socket?.on('booking:status-changed', refresh);
      return () => {
        sequence.current++;
        clearTimeout(timer);
        socket?.off('new_notification', onNotice);
        socket?.off('booking:status-changed', refresh);
      };
    }, [fetchBookings, account])
  );

  // REFRESH BOOKING STATUS
  const refreshBookingStatus = async (booking) => {
    const bookingId = booking._id || booking.bookingId;

    if (!bookingId || !token) {
      return;
    }

    const reading = sequence.current;
    setRefreshingBookingId(bookingId);

    try {
      const response = await bookingService.getBookingStatus(
        bookingId,
        token
      );

      const statusData =
        response?.data?.data ||
        response?.data ||
        response;

      if (reading !== sequence.current || accountId(useAuthStore.getState().user) !== account) return;
      if (!statusData?.status || statusData.bookingId !== bookingId) {
        throw new Error('The booking status could not be retrieved.');
      }
      await fetchBookings(true);
    } catch (err) {
      Alert.alert(
        'Unable to refresh status',
        err.response?.data?.message ||
        err.message ||
        'Please try again.'
      );
    } finally {
      setRefreshingBookingId(null);
    }
  };

  const withReview = (row, review) => ({ ...row, review, canReview: false, canEditReview: review.canEdit === true });

  const onSaved = review => {
    setTarget(null);
    setBookings(rows => rows.map(row => (idOfRow(row) === review.bookingId ? withReview(row, review) : row)));
    if (review.bookingId === askedId && asked.booking) refreshVisits(withReview(asked.booking, review));
    else fetchBookings(true);
  };

  const rows = asked ? bookings.filter(row => idOfRow(row) !== askedId) : bookings;

  return {
    token, activeTab, loading, refreshing, refreshingBookingId, error, page, pages, rows,
    refreshVisits, changeList, fetchBookings, refreshBookingStatus,
    review: {
      target, asked, onSaved,
      open: (booking, requested) => setTarget(requested ? { ...booking, requested: true } : booking),
      close: () => setTarget(null),
      retry: () => checkVisit(asked.notice, { open: true, booking: asked.booking }),
      refresh: () => (targetId === askedId ? refreshVisits(null) : fetchBookings(true)),
    },
  };
}
