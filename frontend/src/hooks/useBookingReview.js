import React, { useMemo, useState } from 'react';
import { Alert } from 'react-native';
import { statusOf } from '../utils/responseUtils';
import { accountOf } from '../utils/bookingUtils';
import bookingService, { slotOptions } from '../services/bookingService';
import { findExisting } from '../services/bookingRecovery';
import useAuthStore from '../store/useAuthStore';
import { clearUnconfirmed, hasUnconfirmed, markUnconfirmed } from '../utils/submissionLock';
import { supports } from '../utils/featureFlags';
import useRedemption from './useRedemption';
import { confirmsQuote } from '../utils/redemption';
import usePriceQuote from './usePriceQuote';
import { PRICE_CHANGED, changedTotal } from '../utils/pricing';
import { formatAmount } from '../utils/formatMoney';
import { toast } from '../utils/toast';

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

export default function useBookingReview({ navigation, route }) {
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
        toast.success("You've joined the queue.");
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
      toast.success('Your booking request has been sent!');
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

  return {
    salon, selectedBarber, selectedDate, selectedSlot, selectedServices, totalAmount, totalDuration,
    token, offPeak, joiningQueue, submitted, isSubmitting, successModalVisible, bookingConfirmation,
    redemptionOn, redemption, quote, priceQuote, priceChange, display, removeService, checkDiscount,
    confirmDisabled, navigateToBookings,
    confirm: submitted ? navigateToBookings : offPeak ? () => setPayOpen(true) : handleConfirmBooking,
    payOpen,
    closeDeposit: () => setPayOpen(false),
    payDeposit: () => { setPayOpen(false); handleConfirmBooking(); },
    queue,
    rebook: () => setQueue(null),
    closeQueue: () => { setQueue(null); navigateToBookings(); },
  };
}
