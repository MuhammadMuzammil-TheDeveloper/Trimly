
import { accountOf } from '../../../utils/bookingUtils';
import QueueStatus from './QueueStatus';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';

import Colors from '../../../constants/Colors';
import { statusOf } from '../../../utils/responseUtils';
import bookingService, { slotOptions } from '../../../services/bookingService';
import useAuthStore from '../../../store/useAuthStore';
import { clearUnconfirmed, hasUnconfirmed, markUnconfirmed } from '../../../utils/submissionLock';
import formatDuration from '../../../utils/formatDuration';
import { supports } from '../../../utils/featureFlags';
import useRedemption from '../../../hooks/useRedemption';
import RedeemPoints from '../../../components/Customer/RedeemPoints';
import DepositSheet from '../../../components/Customer/DepositSheet';
import { confirmsQuote, sameMoney } from '../../../utils/redemption';
import usePriceQuote from '../../../hooks/usePriceQuote';
import { PRICE_CHANGED, changedTotal, priceRows } from '../../../utils/pricing';

// Server refusals the customer can act on, each with its own heading.
const REFUSALS = {
  SLOT_NOT_AVAILABLE: 'Time just taken',
  START_TIME_PASSED: 'Time has passed',
  QUEUE_FULL: 'Queue is full',
  OFF_PEAK_DATE_NOT_ALLOWED: 'Date not allowed',
  OFF_PEAK_TOO_SOON: 'Too soon to book',
  BARBER_ON_LEAVE: 'Barber on leave',
  BARBER_ON_BREAK_NOW: 'Barber on a break',
};

const ACTIVE = ['PENDING', 'PENDING_BARBER', 'PENDING_CUSTOMER', 'PENDING_BARBER_APPROVAL',
  'PENDING_CUSTOMER_RESCHEDULE', 'CONFIRMED', 'IN_PROGRESS'];

// After an unanswered submission, look for what it may have created.
export const findExisting = async (token, current = () => true) => {
  const queue = await bookingService.getMyQueue(token);
  if (!current() || queue?.success !== true || queue.data === undefined) throw new Error('Unable to check');
  if (queue.data !== null) return true;

  // "No active booking" is only true after every page was read consistently.
  const seen = new Set();
  let pages = 1;
  let total;
  for (let page = 1; page <= pages; page += 1) {
    const list = await bookingService.getAllBookings(token, page, 100);
    if (!current() || !Array.isArray(list?.bookings) || !Number.isInteger(list.total) ||
        list.total < 0 || list.totalPages !== Math.ceil(list.total / 100)) throw new Error('Unable to check');
    if (list.bookings.some(booking => ACTIVE.includes(statusOf(booking)))) return true;
    if (!Number.isInteger(list.totalPages) || list.page !== page ||
        (page > 1 && (list.totalPages !== pages || list.total !== total))) throw new Error('Unable to check');
    pages = list.totalPages;
    total = list.total;
    for (const booking of list.bookings) {
      const id = booking._id || booking.bookingId;
      if (!id || !statusOf(booking) || seen.has(id)) throw new Error('Unable to check');
      seen.add(id);
    }
    if (pages > 50) throw new Error('Unable to check');
  }
  if (seen.size !== total) throw new Error('Unable to check');
  return false;
};

const BookingReviewScreen = ({ navigation, route }) => {
  const {
    branchId,
    salon,
    selectedServices: initialServices,
    selectedBarber,
    selectedDate,
    selectedSlot,
  } = route.params || {};

  const accountId = React.useRef(accountOf(useAuthStore.getState())).current;
  const sameAccount = () => {
    const auth = useAuthStore.getState();
    return !!accountId && !!auth.token && accountOf(auth) === accountId;
  };
  const offPeak = selectedSlot?.bookingFlow === 'OFF_PEAK';
  const joiningQueue = selectedSlot?.canJoinQueue === true;
  const token = useAuthStore((state) => state.token);

  const [selectedServices, setSelectedServices] = useState(
    Array.isArray(initialServices) ? initialServices : []
  );

  const sending = React.useRef(false);
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successModalVisible, setSuccessModalVisible] = useState(false);
  const [queue, setQueue] = useState(null);
  const [bookingConfirmation, setBookingConfirmation] = useState(null);
  // Off-peak: the deposit card form opens before the request is sent.
  const [payOpen, setPayOpen] = useState(false);

  const totalAmount = useMemo(
    () =>
      selectedServices.reduce(
        (total, service) =>
          total + Number(service.price || 0),
        0
      ),
    [selectedServices]
  );

  const totalDuration = useMemo(
    () =>
      selectedServices.reduce(
        (total, service) =>
          total + Number(service.durationMinutes || 0),
        0
      ),
    [selectedServices]
  );

  const serviceIds = useMemo(
    () =>
      selectedServices
        .map((service) => service?._id || service?.id)
        .filter(Boolean),
    [selectedServices]
  );

  const barberProfileId =
    selectedBarber?.barberProfileId || selectedBarber?._id;

  // P4-31: points are offered only where the server accepts them (not on queue requests).
  const redemptionOn = supports('redemption');
  const redemption = useRedemption({
    enabled: redemptionOn && !joiningQueue,
    barberProfileId,
    serviceIds,
    date: selectedDate,
    startTime: selectedSlot?.startTime,
  });
  // Once a request is sent, keep showing the price it was sent with.
  const [sentQuote, setSentQuote] = useState(null);
  const signedInAs = useAuthStore(accountOf);
  const quote = !submitted ? redemption.quote : signedInAs === accountId ? sentQuote : null;

  // P4-39: the server prices the selection (salon discounts included) even when no points are used.
  // A queue request has no fixed price, so nothing is asked for it.
  const priceQuote = usePriceQuote({
    enabled: !joiningQueue && !submitted,
    barberProfileId,
    serviceIds,
    date: selectedDate,
    startTime: selectedSlot?.startTime,
  });
  // Set after PRICE_CHANGED: the customer must see the new price and confirm again.
  const [priceChange, setPriceChange] = useState(null);
  // What is shown and what is confirmed: the points quote when one is live, otherwise the plain price.
  const display = quote
    ? { originalSubtotal: quote.originalSubtotal, serviceDiscountAmount: quote.serviceDiscountAmount, subtotal: quote.subtotal,
      discountAmount: quote.discountAmount, totalAmount: quote.totalAmount, depositAmount: quote.depositAmount,
      remainingAmount: quote.remaining }
    : priceQuote.price;

  const barberName =
    selectedBarber?.name ||
    selectedBarber?.fullName ||
    selectedBarber?.userId?.name ||
    'Selected barber';

  const formatAmount = (amount) =>
    Number(amount || 0).toLocaleString();

  const formatDate = (dateString) => {
    if (!dateString) return 'Not selected';

    const date = new Date(`${dateString}T00:00:00Z`);

    return date.toLocaleDateString('en-US', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  };

  const removeService = (serviceId) => {
    setSelectedServices((current) =>
      current.filter(
        (service) =>
          (service._id || service.id) !== serviceId
      )
    );
  };

  const navigateToBookings = () => {
    if (!sameAccount()) return;
    setSuccessModalVisible(false);

    // Find the parent navigator containing the Bookings tab.
    let navigator = navigation;

    while (navigator) {
      const state = navigator.getState?.();

      if (state?.routeNames?.includes('Bookings')) {
        navigator.navigate('Bookings');
        return;
      }

      navigator = navigator.getParent?.();
    }

    // Fallback if the tab navigator cannot be found.
    navigation.goBack();
  };

  const refreshTimes = (message, title = 'Check available times') => Alert.alert(title, message,
    [{ text: 'Refresh available times', onPress: () => navigation.goBack() }]);

  const checkDiscount = async () => {
    const code = await redemption.check();
    if (code === 'START_TIME_PASSED' && sameAccount() && navigation.isFocused?.() !== false) {
      refreshTimes('This time has already passed. Please choose another slot.', REFUSALS.START_TIME_PASSED);
    }
  };

  const handleConfirmBooking = async () => {
    if (isSubmitting || sending.current || submitted) return;

    if (!token || !sameAccount()) {
      Alert.alert(
        'Session expired',
        'Please log in again.'
      );
      return;
    }

    if (!barberProfileId || !branchId) {
      Alert.alert(
        'Barber unavailable',
        'Please select a barber again.'
      );
      return;
    }

    if (!selectedDate || !selectedSlot?.startTime) {
      Alert.alert(
        'Incomplete booking',
        'Please select your appointment date and time.'
      );
      return;
    }

    if (
      selectedServices.length === 0 ||
      serviceIds.length !== selectedServices.length || new Set(serviceIds).size !== serviceIds.length
    ) {
      Alert.alert(
        'Invalid services',
        'Please select at least one valid service.'
      );
      return;
    }

    const bookingData = {
      barberProfileId,
      serviceIds,
      date: selectedDate,
      startTime: selectedSlot.startTime,
    };

    let posted = false;
    let locked = false;
    const stopSubmission = () => {
      locked = true;
      setSubmitted(true);
    };
    const checkBookings = () => {
      stopSubmission();
      markUnconfirmed(accountId);
      Alert.alert('Check your bookings', 'The server did not confirm the result. Check My Bookings before submitting again.',
        [{ text: 'View bookings', onPress: navigateToBookings }]);
    };
    let spending = null;
    try {
      sending.current = true;
      setIsSubmitting(true);

      if (hasUnconfirmed(accountId)) {
        let exists;
        try {
          exists = await findExisting(token, sameAccount);
        } catch {
          if (!sameAccount()) return;
          Alert.alert('Check your bookings',
            'Your earlier submission could not be checked, so nothing was sent.',
            [{ text: 'Not now', style: 'cancel' }, { text: 'View bookings', onPress: navigateToBookings }]);
          return;
        }
        if (!sameAccount()) return;
        if (exists) {
          stopSubmission();
          Alert.alert('Already submitted', 'You have a booking or queue request in My Bookings.',
            [{ text: 'View bookings', onPress: navigateToBookings }]);
          return;
        }
        clearUnconfirmed(accountId);
      }

      // The server chooses the flow. Check again before a request can record a deposit.
      const latest = await bookingService.getAvailableSlots(barberProfileId, selectedDate, serviceIds, token);
      if (!sameAccount() || navigation.isFocused?.() === false) return;
      const current = slotOptions(latest, barberProfileId, selectedDate, branchId, serviceIds)
        .find(slot => slot.startTime === selectedSlot.startTime);
      if (!current || (!current.isAvailable && !current.canJoinQueue) ||
          current.bookingFlow !== selectedSlot.bookingFlow ||
          !!current.endsAfterClosing !== !!selectedSlot.endsAfterClosing ||
          current.canJoinQueue !== joiningQueue || current.endTime !== selectedSlot.endTime) {
        refreshTimes('The time, service duration or booking conditions changed. Please choose a time again.');
        return;
      }
      // A points discount needs a live quote for this exact selection.
      const points = redemption.forBooking();
      if (!points.ok) {
        Alert.alert('Points discount', points.message);
        return;
      }
      spending = points.quote;
      // The total the customer last saw, as the server priced it. If it moved, nothing is created.
      const shownTotal = spending ? spending.totalAmount : priceQuote.price?.totalAmount;
      if (!joiningQueue && !Number.isFinite(shownTotal)) {
        Alert.alert('Price not confirmed', 'The price has not been confirmed yet. Please wait or try again.');
        priceQuote.retry();
        return;
      }
      setPriceChange(null);
      setSentQuote(spending);
      posted = true;
      markUnconfirmed(accountId);
      const response = await bookingService.createBooking(
        { ...bookingData, ...(!joiningQueue && { expectedTotalAmount: shownTotal }),
          ...(spending && { quoteId: spending.quoteId, redeemPoints: spending.points }) },
        useAuthStore.getState().token
      );

      if (!sameAccount()) {
        if (posted) stopSubmission();
        return;
      }
      const booking = response?.data;
      if (response?.success !== true || !booking) return checkBookings();
      // Points: anything but the submitted quote repeated back is not a confirmation.
      if (spending && (booking.queued === true || !confirmsQuote(booking, spending))) return checkBookings();
      if (booking.queued === true) {
        if (offPeak || !Number.isInteger(booking.position) || booking.position < 1) return checkBookings();
        if (booking.bookingId || typeof booking.queueId !== 'string' || !booking.queueId.trim()) return checkBookings();
        stopSubmission();
        clearUnconfirmed(accountId);
        setQueue(booking);
        return;
      }
      const id = booking.bookingId || booking._id;
      const state = statusOf(booking);
      if (typeof id !== 'string' || !id.trim() ||
          !['PENDING_BARBER', 'PENDING_BARBER_APPROVAL', 'CONFIRMED'].includes(state) ||
          booking.branchId !== branchId || booking.customerId !== accountId ||
          booking.date !== selectedDate || booking.startTime !== selectedSlot.startTime ||
          (state !== 'CONFIRMED' && (state === 'PENDING_BARBER_APPROVAL') !== offPeak)) return checkBookings();
      stopSubmission();
      clearUnconfirmed(accountId);
      setBookingConfirmation({
        depositAmount: booking.depositAmount,
        points: spending?.points || 0,
        message: typeof booking.message === 'string' ? booking.message : '',
        appointmentCode:
          (statusOf(booking) === 'CONFIRMED' && booking?.appointmentCode) || 'Available after confirmation',

        status: statusOf(booking),
      });

      setSuccessModalVisible(true);
    } catch (error) {
      if (!sameAccount()) {
        if (posted) stopSubmission();
        return;
      }
      const statusCode = error.response?.status;
      if (posted && statusCode >= 400 && statusCode < 500 && statusCode !== 408) clearUnconfirmed(accountId);
      const serverError = error.response?.data?.error;

      const message =
        error.response?.data?.error?.message || error.response?.data?.message ||
        'Unable to submit your booking. Please try again.';

      if (!posted) {
        refreshTimes('Unable to check availability. No booking request was sent.');
      } else if (serverError?.code === 'CUSTOMER_HAS_ACTIVE_BOOKING') {
        stopSubmission();
        const id = serverError.details?.queueId;
        if (typeof id === 'string' && id.trim()) setQueue({ queueId: id });
        else Alert.alert('Existing booking', message, [{ text: 'View bookings', onPress: navigateToBookings }]);
      } else if (!error.response || statusCode === 408 || statusCode >= 500) {
        checkBookings();
      } else if (serverError?.code === PRICE_CHANGED) {
        // Nothing was created. Show the new price and wait for the customer to confirm it; never resend.
        const from = spending ? spending.totalAmount : priceQuote.price?.totalAmount;
        const to = changedTotal(error);
        if (spending) redemption.refused(PRICE_CHANGED, message);
        setSubmitted(false);
        setSentQuote(null);
        setPriceChange({ from, to });
        priceQuote.refresh();
        Alert.alert('The price changed', (Number.isFinite(to) ? 'The total is now Rs. ' + formatAmount(to) +
          (Number.isFinite(from) ? ' (it was Rs. ' + formatAmount(from) + ')' : '') + '. ' : '') +
          'Review it and confirm again. Nothing was booked.');
      } else if (spending && redemption.refused(serverError?.code, message)) {
        Alert.alert('Points discount', message + ' Nothing was booked.');
      } else if (statusCode === 409 || REFUSALS[serverError?.code] ||
        ['BARBER_ON_BREAK', 'BARBER_UNAVAILABLE_ON_DATE'].includes(serverError?.code)) {
        refreshTimes(message, REFUSALS[serverError?.code]);
      } else {
        Alert.alert('Booking failed', message);
      }
    } finally {
      sending.current = locked;
      setIsSubmitting(false);
    }
  };

  const confirmDisabled = isSubmitting || (!submitted && (selectedServices.length === 0 || redemption.checking ||
    (!joiningQueue && (priceQuote.loading || !display))));

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          onPress={() => navigation.goBack()}
          style={styles.backButton}
          disabled={isSubmitting}
        >
          <Ionicons
            name="arrow-back"
            size={22}
            color={Colors.primary}
          />
        </Pressable>

        <View>
          <Text style={styles.eyebrow}>ALMOST THERE</Text>
          <Text style={styles.headerTitle}>Review booking</Text>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {/* Confirmation heading */}
        <View style={styles.intro}>
          <Text style={styles.introTitle}>
            Your appointment,{'\n'}your way.
          </Text>

          <Text style={styles.introSubtitle}>
            Review everything before confirming your booking.
          </Text>
        </View>

        {/* Salon */}
        <View style={styles.card}>
          <Text style={styles.cardEyebrow}>SALON</Text>

          <View style={styles.infoRow}>
            <View style={styles.iconContainer}>
              <Ionicons
                name="storefront-outline"
                size={22}
                color={Colors.secondary}
              />
            </View>

            <View style={styles.infoContent}>
              <Text style={styles.primaryText}>
                {salon?.name || 'Selected salon'}
              </Text>

              <Text style={styles.secondaryText}>
                {salon?.area ||
                  salon?.city ||
                  salon?.address ||
                  ''}
              </Text>
            </View>
          </View>
        </View>

        {/* Appointment details */}
        <View style={styles.card}>
          <Text style={styles.cardEyebrow}>
            APPOINTMENT DETAILS
          </Text>

          <View style={styles.detailRow}>
            <View style={styles.detailIcon}>
              <Ionicons
                name="person-outline"
                size={19}
                color={Colors.secondary}
              />
            </View>

            <View style={styles.detailContent}>
              <Text style={styles.detailLabel}>BARBER</Text>
              <Text style={styles.detailValue}>
                {barberName}
              </Text>
            </View>
          </View>

          <View style={styles.detailDivider} />

          <View style={styles.detailRow}>
            <View style={styles.detailIcon}>
              <Ionicons
                name="calendar-outline"
                size={19}
                color={Colors.secondary}
              />
            </View>

            <View style={styles.detailContent}>
              <Text style={styles.detailLabel}>DATE</Text>
              <Text style={styles.detailValue}>
                {formatDate(selectedDate)}
              </Text>
            </View>
          </View>

          <View style={styles.detailDivider} />

          <View style={styles.detailRow}>
            <View style={styles.detailIcon}>
              <Ionicons
                name="time-outline"
                size={19}
                color={Colors.secondary}
              />
            </View>

            <View style={styles.detailContent}>
              <Text style={styles.detailLabel}>TIME</Text>
              <Text style={styles.detailValue}>
                {selectedSlot?.startTime || 'Not selected'}
                {selectedSlot?.endTime
                  ? ` – ${selectedSlot.endTime}`
                  : ''}
              </Text>
            </View>
          </View>
        </View>

        {/* Selected services */}
        <View style={styles.servicesSection}>
          <View style={styles.servicesHeading}>
            <View>
              <Text style={styles.sectionTitle}>
                Selected services
              </Text>

              <Text style={styles.sectionSubtitle}>
                {selectedServices.length} services selected
              </Text>
            </View>

            <Pressable
              onPress={() => navigation.goBack()}
              style={styles.editButton}
              disabled={isSubmitting}
            >
              <Text style={styles.editButtonText}>Edit</Text>
            </Pressable>
          </View>

          {selectedServices.length === 0 ? (
            <View style={styles.emptyServices}>
              <Text style={styles.emptyText}>
                No services selected.
              </Text>

              <Pressable
                onPress={() => navigation.goBack()}
              >
                <Text style={styles.editButtonText}>
                  Add services
                </Text>
              </Pressable>
            </View>
          ) : (
            selectedServices.map((service) => {
              const serviceId = service._id || service.id;

              return (
                <View
                  key={serviceId}
                  style={styles.serviceCard}
                >
                  <View style={styles.serviceInfo}>
                    <Text style={styles.serviceName}>
                      {service.name || 'Service'}
                    </Text>

                    <Text style={styles.serviceDuration}>
                      {formatDuration(service.durationMinutes)}
                    </Text>
                  </View>

                  <Text style={styles.servicePrice}>
                    Rs. {formatAmount(service.price)}
                  </Text>

                  <Pressable
                    onPress={() => removeService(serviceId)}
                    hitSlop={10}
                    style={styles.removeButton}
                    disabled={isSubmitting || submitted}
                  >
                    <Ionicons
                      name="close-circle-outline"
                      size={21}
                      color={Colors.textSecondary}
                    />
                  </Pressable>
                </View>
              );
            })
          )}
        </View>

        {/* Price breakdown */}
        <View style={styles.priceCard}>
          <Text style={styles.priceCardTitle}>
            Price breakdown
          </Text>

          {(display ? priceRows(display).filter(row => ['services', 'service', 'points'].includes(row.key))
            : [{ key: 'services', label: 'Services', amount: totalAmount }]).map(row => (
            <View key={row.key} style={styles.priceRow}>
              <Text style={styles.priceLabel}>{row.label}</Text>
              <Text style={styles.priceValue}>
                {row.amount < 0 ? '- ' : ''}Rs. {formatAmount(Math.abs(row.amount))}
              </Text>
            </View>
          ))}

          <View style={styles.priceRow}>
            <Text style={styles.priceLabel}>
              Estimated duration
            </Text>
            <Text style={styles.priceValue}>
              {formatDuration(totalDuration)}
            </Text>
          </View>

          <View style={styles.priceDivider} />

          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Total</Text>
            <Text style={styles.totalValue}>
              Rs. {formatAmount(display ? display.totalAmount : totalAmount)}
            </Text>
          </View>
          {display && (
            <>
              <View style={styles.priceRow}>
                <Text style={styles.priceLabel}>Deposit (30%)</Text>
                <Text style={styles.priceValue}>Rs. {formatAmount(display.depositAmount)}</Text>
              </View>
              <View style={styles.priceRow}>
                <Text style={styles.priceLabel}>Pay at the salon</Text>
                <Text style={styles.priceValue}>Rs. {formatAmount(display.remainingAmount)}</Text>
              </View>
            </>
          )}
          {display && !sameMoney(display.originalSubtotal, totalAmount) && (
            <Text style={styles.secondaryText}>
              The salon's prices changed since you chose these services. This is the current price.
            </Text>
          )}
          {!joiningQueue && !display && !submitted && (
            priceQuote.loading
              ? <ActivityIndicator color={Colors.secondary} />
              : <Pressable onPress={priceQuote.retry} accessibilityRole="button">
                <Text style={styles.secondaryText}>{priceQuote.error || 'The price has not been confirmed.'} Tap to try again.</Text>
              </Pressable>
          )}
          {priceChange && !submitted && (
            <Text style={styles.secondaryText}>
              The price changed
              {Number.isFinite(priceChange.to) ? ' to Rs. ' + formatAmount(priceChange.to) : ''}
              {Number.isFinite(priceChange.from) ? ' from Rs. ' + formatAmount(priceChange.from) : ''}. Confirm to book at the new price.
            </Text>
          )}
        </View>

        {redemptionOn && !submitted && (
          <RedeemPoints
            redemption={redemption}
            onCheck={checkDiscount}
            offPeak={offPeak}
            disabled={isSubmitting}
            unavailableReason={joiningQueue ? 'Points cannot be used on a queue request. You can use them on a regular booking.' : ''}
          />
        )}

        <View style={styles.note}>
          <Ionicons
            name="information-circle-outline"
            size={18}
            color={Colors.secondary}
          />

          <Text style={styles.noteText}>
            {offPeak
              ? 'Off-peak booking. The barber is not working right now, so you pay the 30% deposit first and the barber confirms later. If the barber declines or does not answer, the deposit is refunded. It is not refunded if you cancel.'
              : joiningQueue
                ? 'You can join the queue without a deposit. If the slot opens while your request is being processed, it may go directly to the barber.'
                : 'The barber must accept your request before you can pay the deposit. Check My Bookings for updates.'}
          </Text>
        </View>
        {selectedSlot?.endsAfterClosing ? (
          <View style={styles.note}>
            <Ionicons name="alert-circle-outline" size={18} color={Colors.secondary} />
            <Text style={styles.noteText}>This slot is at the end of the barber's working day. The barber may decline this request.</Text>
          </View>
        ) : null}
      </ScrollView>

      {/* Bottom confirmation bar */}
      <View style={styles.bottomBar}>
        <View>
          <Text style={styles.bottomLabel}>{quote ? 'TOTAL AFTER POINTS' : 'TOTAL AMOUNT'}</Text>
          <Text style={styles.bottomPrice}>
            Rs. {formatAmount(display ? display.totalAmount : totalAmount)}
          </Text>
        </View>

        <Pressable
          style={[
            styles.confirmButton,
            confirmDisabled && styles.disabledButton,
          ]}
          disabled={confirmDisabled}
          onPress={submitted ? navigateToBookings : offPeak ? () => setPayOpen(true) : handleConfirmBooking}
        >
          {isSubmitting ? (
            <ActivityIndicator
              color={Colors.white}
              size="small"
            />
          ) : (
            <>
              <Text style={styles.confirmButtonText}>
                {submitted ? 'My bookings' : priceChange ? 'Confirm new price' : joiningQueue ? 'Request queue' : offPeak ? 'Pay deposit' : 'Confirm booking'}
              </Text>

              <Ionicons
                name="arrow-forward"
                size={17}
                color={Colors.white}
              />
            </>
          )}
        </Pressable>
      </View>

      {offPeak && !submitted && (
        <DepositSheet
          visible={payOpen}
          amount={display?.depositAmount}
          busy={isSubmitting}
          onClose={() => setPayOpen(false)}
          onPay={() => { setPayOpen(false); handleConfirmBooking(); }}
        />
      )}

      {queue && <QueueStatus token={token} entry={queue} onRebook={() => setQueue(null)} close={() => {
        setQueue(null);
        navigateToBookings();
      }} />}
      {/* Booking success modal */}
      <Modal
        visible={successModalVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => {}}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.successModal}>
            <View style={styles.successIconContainer}>
              <Ionicons
                name="checkmark"
                size={34}
                color={Colors.white}
              />
            </View>

            <Text style={styles.successEyebrow}>
              BOOKING SUBMITTED
            </Text>

            <Text style={styles.successTitle}>
              You're one step{'\n'}closer to looking sharp.
            </Text>

            <Text style={styles.successDescription}>
              {bookingConfirmation?.status === 'PENDING_BARBER_APPROVAL'
                ? 'Awaiting barber approval. The simulated deposit has already been recorded.'
                : bookingConfirmation?.status === 'CONFIRMED'
                  ? 'Your appointment is confirmed.'
                  : 'Your booking request has been sent to the barber.'}
            </Text>

            <View style={styles.confirmationCard}>
              <Text style={styles.confirmationLabel}>
                APPOINTMENT CODE
              </Text>

              <Text style={styles.appointmentCode}>
                {bookingConfirmation?.appointmentCode ||
                  'Not available'}
              </Text>

              <View style={styles.confirmationDivider} />

              <View style={styles.confirmationStatusRow}>
                <Text style={styles.confirmationLabel}>
                  BOOKING STATUS
                </Text>

                <View style={styles.pendingBadge}>
                  <View style={styles.pendingDot} />

                  <Text style={styles.pendingText}>
                    {bookingConfirmation?.status === 'CONFIRMED' ? 'Confirmed' : 'Awaiting barber'}
                  </Text>
                </View>
              </View>
            </View>

            <View style={styles.acceptanceNote}>
              <Ionicons
                name="time-outline"
                size={18}
                color={Colors.secondary}
              />

              <Text style={styles.acceptanceText}>
                {bookingConfirmation?.status === 'PENDING_BARBER_APPROVAL'
                  ? (Number.isFinite(bookingConfirmation.depositAmount)
                    ? 'Deposit paid: Rs ' + formatAmount(bookingConfirmation.depositAmount) + '. No further payment is due. The barber will confirm your visit.'
                    : 'Do not pay another deposit. Check My Bookings for updates.')
                  : bookingConfirmation?.message || 'Check My Bookings for updates.'}
                {bookingConfirmation?.points > 0 && (offPeak
                  ? ` ${bookingConfirmation.points} points were used.`
                  : ` ${bookingConfirmation.points} points will be used when you pay the deposit.`)}
              </Text>
            </View>

            <Pressable
              style={styles.modalButton}
              onPress={navigateToBookings}
            >
              <Text style={styles.modalButtonText}>
                View my bookings
              </Text>

              <Ionicons
                name="arrow-forward"
                size={18}
                color={Colors.white}
              />
            </Pressable>

            <Text style={styles.modalFooter}>
              THANK YOU FOR CHOOSING TRIMLY
            </Text>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 55,
    paddingBottom: 18,
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: Colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  eyebrow: {
    color: Colors.secondary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 2,
  },
  headerTitle: {
    color: Colors.primary,
    fontSize: 23,
    fontWeight: '700',
    marginTop: 3,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingBottom: 35,
  },
  intro: {
    marginBottom: 23,
  },
  introTitle: {
    fontSize: 28,
    lineHeight: 35,
    fontWeight: '700',
    color: Colors.primary,
  },
  introSubtitle: {
    fontSize: 13,
    color: Colors.textSecondary,
    marginTop: 8,
    lineHeight: 20,
  },
  card: {
    backgroundColor: Colors.white,
    padding: 17,
    borderRadius: 15,
    marginBottom: 15,
  },
  cardEyebrow: {
    color: Colors.textSecondary,
    fontSize: 10,
    letterSpacing: 1.5,
    fontWeight: '700',
    marginBottom: 16,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconContainer: {
    width: 46,
    height: 46,
    borderRadius: 12,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoContent: {
    flex: 1,
    marginLeft: 13,
  },
  primaryText: {
    color: Colors.primary,
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryText: {
    color: Colors.textSecondary,
    fontSize: 12,
    marginTop: 4,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 5,
  },
  detailIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  detailContent: {
    flex: 1,
  },
  detailLabel: {
    color: Colors.textSecondary,
    fontSize: 9,
    letterSpacing: 1,
    fontWeight: '700',
  },
  detailValue: {
    color: Colors.primary,
    fontSize: 13,
    fontWeight: '600',
    marginTop: 4,
  },
  detailDivider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: 12,
    marginLeft: 48,
  },
  servicesSection: {
    marginTop: 12,
    marginBottom: 20,
  },
  servicesHeading: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  sectionTitle: {
    color: Colors.primary,
    fontSize: 18,
    fontWeight: '700',
  },
  sectionSubtitle: {
    color: Colors.textSecondary,
    fontSize: 12,
    marginTop: 4,
  },
  editButton: {
    paddingHorizontal: 15,
    paddingVertical: 8,
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: 20,
  },
  editButtonText: {
    color: Colors.primary,
    fontSize: 12,
    fontWeight: '700',
  },
  serviceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    padding: 15,
    borderRadius: 12,
    marginBottom: 9,
  },
  serviceInfo: {
    flex: 1,
  },
  serviceName: {
    color: Colors.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  serviceDuration: {
    color: Colors.textSecondary,
    fontSize: 11,
    marginTop: 5,
  },
  servicePrice: {
    color: Colors.primary,
    fontSize: 13,
    fontWeight: '700',
    marginRight: 12,
  },
  removeButton: {
    padding: 3,
  },
  emptyServices: {
    backgroundColor: Colors.white,
    borderRadius: 12,
    padding: 20,
    alignItems: 'center',
  },
  emptyText: {
    color: Colors.textSecondary,
    fontSize: 13,
    marginBottom: 12,
  },
  priceCard: {
    backgroundColor: Colors.surfaceSecondary,
    padding: 18,
    borderRadius: 15,
  },
  priceCardTitle: {
    color: Colors.primary,
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 18,
  },
  priceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  priceLabel: {
    color: Colors.textSecondary,
    fontSize: 12,
  },
  priceValue: {
    color: Colors.primary,
    fontSize: 12,
    fontWeight: '600',
  },
  priceDivider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: 5,
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
  },
  totalLabel: {
    color: Colors.primary,
    fontSize: 15,
    fontWeight: '700',
  },
  totalValue: {
    color: Colors.primary,
    fontSize: 18,
    fontWeight: '700',
  },
  note: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 18,
    marginBottom: 10,
  },
  noteText: {
    flex: 1,
    color: Colors.textSecondary,
    fontSize: 11,
    lineHeight: 17,
    marginLeft: 8,
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
    paddingBottom: 25,
    backgroundColor: Colors.white,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  bottomLabel: {
    color: Colors.textSecondary,
    fontSize: 9,
    letterSpacing: 1,
    fontWeight: '700',
  },
  bottomPrice: {
    color: Colors.primary,
    fontSize: 19,
    fontWeight: '700',
    marginTop: 3,
  },
  confirmButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    paddingHorizontal: 19,
    paddingVertical: 15,
    borderRadius: 10,
    gap: 9,
  },
  disabledButton: {
    opacity: 0.4,
  },
  confirmButtonText: {
    color: Colors.white,
    fontSize: 12,
    fontWeight: '700',
  },

  // Success modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 13, 11, 0.72)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 22,
  },
  successModal: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: Colors.background,
    borderRadius: 22,
    paddingHorizontal: 24,
    paddingTop: 30,
    paddingBottom: 22,
    alignItems: 'center',
  },
  successIconContainer: {
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 22,
  },
  successEyebrow: {
    color: Colors.secondary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 2,
    marginBottom: 12,
  },
  successTitle: {
    color: Colors.primary,
    fontSize: 25,
    lineHeight: 32,
    fontWeight: '700',
    textAlign: 'center',
  },
  successDescription: {
    color: Colors.textSecondary,
    fontSize: 12,
    lineHeight: 19,
    textAlign: 'center',
    marginTop: 12,
    marginBottom: 23,
  },
  confirmationCard: {
    width: '100%',
    backgroundColor: Colors.white,
    borderRadius: 14,
    padding: 17,
  },
  confirmationLabel: {
    color: Colors.textSecondary,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1.2,
  },
  appointmentCode: {
    color: Colors.primary,
    fontSize: 21,
    fontWeight: '700',
    letterSpacing: 1,
    marginTop: 7,
  },
  confirmationDivider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: 15,
  },
  confirmationStatusRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  pendingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF3DC',
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 20,
    gap: 6,
  },
  pendingDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#C58A28',
  },
  pendingText: {
    color: '#95651C',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  acceptanceNote: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 19,
    marginBottom: 22,
    paddingHorizontal: 4,
  },
  acceptanceText: {
    flex: 1,
    color: Colors.textSecondary,
    fontSize: 11,
    lineHeight: 17,
    marginLeft: 9,
  },
  modalButton: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    borderRadius: 11,
    paddingVertical: 16,
    gap: 10,
  },
  modalButtonText: {
    color: Colors.white,
    fontSize: 13,
    fontWeight: '700',
  },
  modalFooter: {
    color: Colors.textSecondary,
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 1.5,
    marginTop: 20,
  },
});

export default BookingReviewScreen;
