import React from 'react';
import {
  View,
  Text,
  StatusBar,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import ReviewEditor from '../../../components/shared/ReviewEditor';
import { ReviewPager } from '../../../components/shared/ReviewList';
import { useTheme, useThemedStyles } from '../../../theme/useTheme';
import { ScreenHeader } from '../../../components/ui/Surfaces';
import { SegmentedTabs } from '../../../components/ui/Controls';
import { Feedback, feedbackStyles } from '../../../components/ui/Feedback';
import BookingTicket from '../../../components/Customer/BookingTicket';
import useSalonPhotos from '../../../hooks/useSalonPhotos';
import { publicPhotos } from '../../../utils/salonMap';
import useAuthStore from '../../../store/useAuthStore';
import { useNavigation } from '@react-navigation/native';

import { accountId } from '../../../utils/noticeRoute';
import { QueueCard } from '../Explore/QueueStatus';
import CancelBooking, { RefundNote } from './CancelBooking';
import { bookingCard, bookingBranch, featuredIndex } from '../../../utils/bookingCard';
import useMyBookings from '../../../hooks/useMyBookings';

// What the customer reads above the visit a review request named, by outcome of findVisit.
const GONE = 'This visit is no longer available on your account.';
const visitText = {
  loading: 'Checking your visit...',
  create: 'This is the visit you were asked to review.',
  edit: 'You already reviewed this visit. You can still change your review.',
  locked: 'You already reviewed this visit. It can no longer be changed.',
  closed: 'Reviews close 14 days after a visit, so this one can no longer be reviewed.',
  refused: 'This visit cannot be reviewed.',
  notDone: 'This visit was not completed, so there is nothing to review.',
  missing: GONE,
  withheld: GONE,
  unverified: 'We could not check whether this visit can be reviewed.',
  failed: 'We could not open this visit. Check your connection and try again.',
};
const retryable = ['unverified', 'failed'];

const tabs = [{ key: 'upcoming', label: 'Upcoming' }, { key: 'past', label: 'Past' }];

const BookingsScreen = ({ route } = {}) => {
  const account = useAuthStore(state => accountId(state.user));
  return <BookingList key={account} account={account} route={route} />;
};

const BookingList = ({ account, route }) => {
  const navigation = useNavigation();
  const {
    token, activeTab, loading, refreshing, refreshingBookingId, error, page, pages, rows,
    refreshVisits, changeList, fetchBookings, refreshBookingStatus, review,
  } = useMyBookings({ account, route });
  const { target, asked, onSaved } = review;
  const openChat = bookingId => navigation.navigate('Inbox', {
    screen: 'ChatScreen', params: { bookingId }, initial: false,
  });

  const styles = useThemedStyles(makeStyles);
  const feedback = useThemedStyles(feedbackStyles);
  const { colors } = useTheme();
  const upcoming = activeTab === 'upcoming';
  const lead = upcoming ? featuredIndex(rows) : -1;
  // Prefer supplied covers. Limit additional public photo reads to the first few upcoming tickets.
  const coverIds = upcoming && token && !loading && !error
    ? [rows[lead], ...rows.slice(0, 5)].filter(row => row && !publicPhotos(row.branchId || row.salon).length)
      .map(bookingBranch).filter(Boolean)
    : [];
  const photosOf = useSalonPhotos([...new Set(coverIds)]);

  const renderBookingCard = (booking, outcome, featured = false) => {
    const card = bookingCard(booking, activeTab, outcome);
    const { salon, bookingId, bookingDate, status, saved, action, canRefreshStatus,
      canMessage, awaitingReschedule, canCancel, canPay, completedVisit } = card;
    const photos = publicPhotos(salon);
    const refreshingStatus = refreshingBookingId === bookingId;
    const actions = (canRefreshStatus || canPay || awaitingReschedule || completedVisit || status === 'CANCELLED') ? (
      <View style={styles.actions}>
        {canPay && (
          <TouchableOpacity style={styles.reviewButton} accessibilityRole="button"
            onPress={() => navigation.navigate('Payment', { booking, account })}>
            <Ionicons name="card-outline" size={18} color={colors.onAction} />
            <Text style={styles.reviewButtonText}>Pay Deposit - Rs. {booking.depositAmount}</Text>
          </TouchableOpacity>
        )}
        {awaitingReschedule && (
          <>
            <TouchableOpacity style={styles.reviewButton} accessibilityRole="button"
              onPress={() => navigation.navigate('Notifications', { appointment: { bookingId, account } })}>
              <Text style={styles.reviewButtonText}>Review new time</Text>
            </TouchableOpacity>
            <Text style={styles.reviewComment}>Answer the barber's new time first. Rejecting it refunds your deposit.</Text>
          </>
        )}
        {canRefreshStatus && (
          <TouchableOpacity accessibilityRole="button" style={styles.refreshStatus}
            onPress={() => refreshBookingStatus(booking)} disabled={refreshingStatus}>
            {refreshingStatus ? <ActivityIndicator size="small" color={colors.onCard} /> :
              <Ionicons name="refresh-outline" size={16} color={colors.onCard} />}
            <Text style={styles.reviewedText}>Refresh booking status</Text>
          </TouchableOpacity>
        )}
        {upcoming && status === 'PENDING_BARBER' && (
          <Text style={styles.reviewComment}>Waiting for barber to accept your booking.</Text>
        )}
        {upcoming && status === 'PENDING_BARBER_APPROVAL' && (
          <Text style={styles.reviewComment}>Awaiting barber approval. Your off-peak deposit is recorded.</Text>
        )}
        {status === 'CANCELLED' && <RefundNote bookingId={bookingId} account={account} />}
        {/* REVIEW BUTTON */}
        {completedVisit && (
          <View>
            {/* Read-only chat history */}
            <TouchableOpacity
              accessibilityRole="button" style={[styles.reviewButton, { marginBottom: 10 }]}
              onPress={() => openChat(bookingId)}
            >
              <Ionicons
                name="chatbubbles-outline"
                size={17}
                color={colors.onAction}
              />

              <Text style={styles.reviewButtonText}>
                View Chat
              </Text>
            </TouchableOpacity>

            {!!saved && (
              <View style={styles.savedReview}>
                <Text style={styles.reviewedText}>Your rating · {saved.rating}/5</Text>
                {!!saved.comment && <Text style={styles.reviewComment}>{saved.comment}</Text>}
              </View>
            )}
            {action ? (
              <TouchableOpacity accessibilityRole="button" style={styles.reviewButton}
                onPress={() => review.open(booking, outcome)}>
                <Ionicons name="star-outline" size={17} color={colors.onAction} />
                <Text style={styles.reviewButtonText}>
                  {action === 'edit' ? 'Edit review' : 'Write review'}
                </Text>
              </TouchableOpacity>
            ) : !saved && !outcome && (
              <Text style={styles.reviewComment}>Review unavailable for this visit.</Text>
            )}
          </View>
        )}
      </View>
    ) : null;
    return (
      <BookingTicket key={bookingId} booking={booking} card={card} featured={featured} highlighted={!!outcome}
        photos={photos.length ? photos : photosOf(bookingBranch(booking))}
        date={formatDate(bookingDate)} time={formatTime(booking.startTime)} end={formatTime(booking.endTime)}
        actions={actions}>
        {canMessage && (
          <TouchableOpacity accessibilityRole="button" style={styles.reviewButton} onPress={() => openChat(bookingId)}>
            <Ionicons name="chatbubble-ellipses-outline" size={17} color={colors.onAction} />
            <Text style={styles.reviewButtonText}>Message Barber</Text>
          </TouchableOpacity>
        )}
        {canCancel && <CancelBooking bookingId={bookingId} account={account} onChanged={() => fetchBookings(true)} />}
      </BookingTicket>
    );
  };

  // The visit a review request asked for, above the rest of the list.
  const renderRequest = () => (
    <View style={styles.request}>
      <View style={styles.requestHead} accessibilityLiveRegion="polite">
        {asked.outcome === 'loading'
          ? <ActivityIndicator size="small" color={colors.onCard} />
          : <Ionicons name={retryable.includes(asked.outcome) ? 'alert-circle-outline' : 'star-outline'}
              size={20} color={colors.onCard} />}
        <Text style={styles.requestText}>{visitText[asked.outcome]}</Text>
      </View>
      {retryable.includes(asked.outcome) && (
        <TouchableOpacity style={styles.requestRetry} accessibilityRole="button"
          onPress={review.retry}>
          <Text style={styles.retryText}>Try again</Text>
        </TouchableOpacity>
      )}
      {!!asked.booking && renderBookingCard(asked.booking, asked.outcome)}
    </View>
  );

  const other = lead < 0 ? rows : rows.filter((_, index) => index !== lead);
  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={colors.chrome} />
      <ScreenHeader title="Bookings" actions={
        <View style={styles.headerActions}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Refresh bookings"
            style={styles.icon} onPress={() => refreshVisits()} disabled={loading || refreshing}>
            <Ionicons name="refresh-outline" size={22} color={colors.onChrome} />
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Notifications"
            style={styles.icon} onPress={() => navigation.navigate('Notifications')}>
            <Ionicons name="notifications-outline" size={24} color={colors.onChrome} />
          </TouchableOpacity>
        </View>
      }>
        <SegmentedTabs options={tabs} value={activeTab} onChange={tab => changeList(tab)} />
      </ScreenHeader>
      <ScrollView key={asked?.notice.notificationId ?? 'list'} contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => refreshVisits()}
          tintColor={colors.text} colors={[colors.action]} />}>
        {upcoming && !!token && (
          <QueueCard token={token} refreshing={refreshing} refreshBookings={() => fetchBookings(true)} />
        )}
        {!!asked && renderRequest()}
        {loading ? (
          <Feedback styles={feedback} state="loading" message="Loading your bookings..." color={colors.text} />
        ) : error ? (
          <Feedback styles={feedback} state="error" message={error} title="Could not load bookings"
            action="Try Again" onAction={() => fetchBookings()} />
        ) : rows.length ? (
          <>
            {lead >= 0 && renderBookingCard(rows[lead], undefined, true)}
            {lead >= 0 && other.length > 0 && (
              <Text style={styles.later} accessibilityRole="header">{lead === 0 ? 'Later' : 'Other bookings'}</Text>
            )}
            {other.map(row => renderBookingCard(row))}
          </>
        ) : !asked && (
          <Feedback state="empty" styles={feedback}
            icon={<Ionicons name="calendar-clear-outline" size={34} color={colors.textMuted} />}
            title={upcoming ? 'No upcoming appointments' : 'No past appointments'}
            message={upcoming ? 'Your upcoming salon appointments will appear here.' : 'Your completed appointments will appear here.'} />
        )}
        {!upcoming && pages > 1 && !loading && !error && (
          <View style={styles.pager}><ReviewPager page={page} pages={pages} change={next => changeList('past', next)} /></View>
        )}
      </ScrollView>
      {!!target && !!token && (
        <ReviewEditor account={account} booking={target} review={target.review}
          close={review.close} saved={onSaved} refresh={review.refresh} />
      )}
    </View>
  );
};

// FORMAT DATE
const formatDate = (date) => {
  if (!date) return 'Date unavailable';

  const datePart = String(date).slice(0, 10);
  const parsedDate = new Date(`${datePart}T00:00:00.000Z`);

  if (Number.isNaN(parsedDate.getTime())) {
    return 'Date unavailable';
  }

  return new Intl.DateTimeFormat('en-PK', {
    day: 'numeric',
    weekday: 'short',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(parsedDate);
};

// FORMAT TIME
const formatTime = (time) => {
  if (typeof time !== 'string' || !time) return '';

  const [hour, minute] = time.split(':').map(Number);

  if (
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return '';
  }

  const period = hour >= 12 ? 'PM' : 'AM';
  const formattedHour = hour % 12 || 12;

  return `${formattedHour}:${String(minute).padStart(2, '0')} ${period}`;
};

function makeStyles({ colors: c, typography: t, radius: r, spacing: p, minTouchSize }) {
  return {
    container: { flex: 1, backgroundColor: c.background },
    list: { padding: p.md, paddingBottom: p.xl, gap: p.md },
    headerActions: { flexDirection: 'row' },
    icon: { minWidth: minTouchSize, minHeight: minTouchSize, justifyContent: 'center', alignItems: 'center' },
    later: { ...t.heading, color: c.text, marginTop: p.sm, marginHorizontal: p.xs },
    actions: { paddingHorizontal: p.md, paddingBottom: p.md, gap: p.sm },
    reviewButton: { minHeight: minTouchSize, padding: p.sm, backgroundColor: c.action, borderRadius: r.pill,
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: p.sm },
    reviewButtonText: { ...t.label, color: c.onAction, flexShrink: 1, textAlign: 'center' },
    refreshStatus: { minHeight: minTouchSize, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: p.sm },
    reviewedText: { ...t.label, flexShrink: 1, color: c.onCard },
    reviewComment: { ...t.body, color: c.onCardMuted },
    savedReview: { gap: p.xs, marginBottom: p.md },
    request: { gap: p.sm, borderRadius: r.card, padding: p.sm, backgroundColor: c.card },
    requestHead: { flexDirection: 'row', alignItems: 'center', gap: p.sm, padding: p.sm },
    requestText: { ...t.body, color: c.onCard, flexShrink: 1 },
    requestRetry: { alignItems: 'center', justifyContent: 'center', minHeight: minTouchSize },
    retryText: { ...t.label, color: c.onCard },
    pager: { backgroundColor: c.card, borderRadius: r.md, padding: p.sm },
  };
}

export default BookingsScreen;
