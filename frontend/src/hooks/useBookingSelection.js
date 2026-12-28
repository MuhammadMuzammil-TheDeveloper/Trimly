import React, { useEffect, useMemo, useState } from 'react';
import { Alert, AppState } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import bookingService, { slotOptions, rankBarbers } from '../services/bookingService';
import useAuthStore from '../store/useAuthStore';
import { getBarberSocket } from '../services/barberSocket';
import { karachiDate } from '../utils/bookingUtils';
import useSuggestedSlots from './useSuggestedSlots';

export const canBook = barber => !!barber && barber.isAvailable === true && !barber.currentBreak;

// Barber, date and slot form a single selection. Changing a parent resets its children.
export default function useBookingSelection({ navigation, route }) {
  const {
    branchId,
    salon,
    selectedServices = [],
    totalAmount,
    totalDuration,
    preselectBarberId,
    preselectDate,
  } = route.params || {};
  // A rebooking suggestion is applied once, then the customer is in control.
  const suggestion = React.useRef({ barberId: preselectBarberId, date: preselectDate });

  const token = useAuthStore((state) => state.token);

  const serviceIds = useMemo(() => [...new Set(
    selectedServices.map(service => service?._id || service?.id).filter(Boolean)
  )], [selectedServices]);
  const hasValidServices = serviceIds.length > 0 && serviceIds.length === selectedServices.length;

  const [checkOtherDates, setCheckOtherDates] = useState(false);
  const [canCheckQueue, setCanCheckQueue] = useState(false);
  const [slotMessage, setSlotMessage] = useState('');
  const [barbers, setBarbers] = useState([]);
  const [selectedBarber, setSelectedBarber] = useState(null);

  const [availableDates, setAvailableDates] = useState([]);
  const [selectedDate, setSelectedDate] = useState('');

  const [availableSlots, setAvailableSlots] = useState([]);
  const [selectedSlot, setSelectedSlot] = useState(null);

  const [loadingBarbers, setLoadingBarbers] = useState(true);
  const [loadingDates, setLoadingDates] = useState(false);
  const [loadingSlots, setLoadingSlots] = useState(false);

  const [barberError, setBarberError] = useState('');
  const [dateError, setDateError] = useState('');
  const [slotError, setSlotError] = useState('');

  const selectedBarberId =
    selectedBarber?.barberProfileId || selectedBarber?._id;

  const focused = useIsFocused();
  const [refresh, setRefresh] = useState(0);
  const retry = () => setRefresh(value => value + 1);
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state === 'active') retry();
    });
    return () => sub.remove();
  }, []);

  // A barber starting or ending a break changes what can be booked.
  useEffect(() => {
    if (!focused) return;
    const socket = getBarberSocket?.();
    if (!socket) return;
    const onBreakChange = event => {
      if (event?.branchId === branchId) retry();
    };
    socket.on('barber:break-started', onBreakChange);
    socket.on('barber:break-ended', onBreakChange);
    return () => {
      socket.off('barber:break-started', onBreakChange);
      socket.off('barber:break-ended', onBreakChange);
    };
  }, [focused, branchId, token]);

  const remindingNow = React.useRef(false);
  const [reminding, setReminding] = useState('');
  const remindMe = async (barberId) => {
    const current = () => token && useAuthStore.getState().token === token && navigation.isFocused();
    if (remindingNow.current || !current()) return;
    remindingNow.current = true;
    setReminding(barberId);
    try {
      const response = await bookingService.remindWhenBreakEnds(barberId, token);
      if (!current()) return;
      if (response?.success !== true) throw new Error('not saved');
      Alert.alert('Reminder set', response.message || 'We will notify you when the barber is back.');
    } catch (error) {
      if (!current()) return;
      Alert.alert('Reminder not set', error.response?.data?.error?.message ||
        error.response?.data?.message || 'Please refresh and try again.');
      retry();
    } finally {
      remindingNow.current = false;
      setReminding('');
    }
  };

  // Fetch barbers belonging to the selected salon.
  useEffect(() => {
    if (!focused) return;
    let active = true;

    const fetchBarbers = async () => {
      if (!token || !branchId) {
        setBarberError(
          'Salon or login information is unavailable.'
        );
        setLoadingBarbers(false);
        return;
      }

      try {
        setLoadingBarbers(true);
        setBarberError('');

        const response = await bookingService.getSalonBarbers(
          branchId,
          token
        );

        if (!active) return;

        const salonList = Array.isArray(response)
          ? response
          : response?.barbers;

        // Recommendations only order the list; booking works without them.
        let recommended = null;
        try {
          recommended = (await bookingService.getRecommendedBarbers?.(branchId, token))?.groups;
        } catch { /* keep the salon order */ }
        if (!active) return;

        const barberList = rankBarbers(salonList, recommended, branchId);

        setBarbers(barberList);

        // Clear a selection if the barber is no longer returned.
        setSelectedBarber((current) => {
          if (!current) {
            const wanted = suggestion.current?.barberId;
            if (suggestion.current) suggestion.current.barberId = null;
            return barberList.find(barber =>
              wanted && (barber.barberProfileId || barber._id) === wanted && canBook(barber)) || null;
          }

          const currentId =
            current.barberProfileId || current._id;

          const updatedBarber = barberList.find(
            (barber) =>
              (barber.barberProfileId || barber._id) === currentId
          );

          return canBook(updatedBarber) ? updatedBarber : null;
        });
      } catch (error) {
        if (!active) return;

        setBarberError(
          error.response?.data?.error?.message || error.response?.data?.message ||
            'Unable to load barbers. Please try again.'
        );
      } finally {
        if (active) {
          setLoadingBarbers(false);
        }
      }
    };

    fetchBarbers();

    return () => {
      active = false;
    };
  }, [branchId, token, focused, refresh]);

  // Fetch available dates for the selected barber and services.
  useEffect(() => {
    if (!focused) return;
    let active = true;

    const fetchDates = async () => {
      setCheckOtherDates(false);
      setCanCheckQueue(false);
      setAvailableDates([]);
      setSelectedDate('');
      setAvailableSlots([]);
      setSelectedSlot(null);
      setDateError('');
      setSlotError('');

      if (
        !selectedBarberId ||
        !hasValidServices ||
        !token ||
        selectedBarber?.isAvailable === false ||
        selectedBarber?.currentBreak
      ) {
        setLoadingDates(false);
        return;
      }

      try {
        setLoadingDates(true);

        const response = await bookingService.getAvailableDates(
          selectedBarberId,
          serviceIds,
          token
        );

        if (!active) return;

        setCanCheckQueue(response.bookingFlow === 'TIMER');
        const dates = [...response.availableDates];
        // The dates endpoint only counts free times. Check today and a requested
        // rebooking date for queue-only availability without polling every day.
        if (response.bookingFlow === 'TIMER') {
          for (const day of new Set([karachiDate(), suggestion.current?.date])) {
            if (!active) return;
            if (!day || dates.includes(day)) continue;
            try {
              const details = await bookingService.getAvailableSlots(selectedBarberId, day, serviceIds, token);
              if (slotOptions(details, selectedBarberId, day, branchId, serviceIds)
                .some(slot => slot.isAvailable || slot.canJoinQueue)) dates.push(day);
            } catch { /* Other dates are still usable. */ }
          }
        }
        if (!active) return;
        dates.sort();
        setAvailableDates(
          dates.filter(
            (date) =>
              typeof date === 'string' &&
              /^\d{4}-\d{2}-\d{2}$/.test(date)
          )
        );
        const wantedDate = suggestion.current?.date;
        if (wantedDate && dates.includes(wantedDate)) setSelectedDate(wantedDate);
        if (suggestion.current) suggestion.current.date = null;
      } catch (error) {
        if (!active) return;

        setDateError(
          error.response?.data?.error?.message || error.response?.data?.message ||
            'Unable to load available dates. Please try again.'
        );
      } finally {
        if (active) {
          setLoadingDates(false);
        }
      }
    };

    fetchDates();

    return () => {
      active = false;
    };
  }, [
    focused, refresh, branchId,
    selectedBarberId,
    selectedBarber?.isAvailable,
    hasValidServices,
    serviceIds,
    token,
  ]);

  // Fetch available time slots for the selected date.
  useEffect(() => {
    if (!focused) return;
    let active = true;

    const fetchSlots = async () => {
      setSlotMessage('');
      setAvailableSlots([]);
      setSelectedSlot(null);
      setSlotError('');

      if (
        !selectedBarberId ||
        !selectedDate ||
        !hasValidServices ||
        !token ||
        selectedBarber?.isAvailable === false
      ) {
        setLoadingSlots(false);
        return;
      }

      try {
        setLoadingSlots(true);

        const response = await bookingService.getAvailableSlots(
          selectedBarberId,
          selectedDate,
          serviceIds,
          token
        );

        if (!active) return;

        setSlotMessage(typeof response.message === 'string' ? response.message : '');
        setAvailableSlots(slotOptions(response, selectedBarberId, selectedDate, branchId, serviceIds));
      } catch (error) {
        if (!active) return;

        setSlotError(
          error.response?.data?.error?.message || error.response?.data?.message ||
            'Unable to load available time slots. Please try another date.'
        );
      } finally {
        if (active) {
          setLoadingSlots(false);
        }
      }
    };

    fetchSlots();

    return () => {
      active = false;
    };
  }, [
    focused, refresh, branchId,
    selectedBarberId,
    selectedDate,
    selectedBarber?.isAvailable,
    hasValidServices,
    serviceIds,
    token,
  ]);

  // P4-37: suggestions re-rank the real slots above; they never add one.
  const suggestions = useSuggestedSlots({
    barberId: selectedBarberId,
    date: selectedDate,
    serviceIds,
    slots: availableSlots,
    ready: focused && hasValidServices && canBook(selectedBarber) && !loadingSlots && !slotError,
    token,
  });

  const handleBarberSelect = (barber) => {
    if (!canBook(barber) ||
      (barber.barberProfileId || barber._id) === selectedBarberId) return;

    setSelectedBarber(barber);
    setSelectedDate('');
    setSelectedSlot(null);
    setAvailableDates([]);
    setAvailableSlots([]);
    setDateError('');
    setSlotError('');
  };

  const handleDateSelect = (date) => {
    if (date === selectedDate) return;
    setSelectedDate(date);
    setSelectedSlot(null);
    setAvailableSlots([]);
    setSlotError('');
  };

  const handleSlotSelect = (slot) => {
    if (!slot?.isAvailable && !slot?.canJoinQueue) return;
    setSelectedSlot(slot);
  };

  const handleContinue = () => {
    if (
      !hasValidServices ||
      !selectedBarberId ||
      !canBook(selectedBarber) ||
      !selectedDate ||
      !selectedSlot?.startTime ||
      (!selectedSlot.isAvailable && !selectedSlot.canJoinQueue)
    ) {
      return;
    }

    if (!canContinue) return;
    navigation.navigate('BookingReview', {
      branchId,
      salon,
      selectedServices,
      totalAmount,
      totalDuration,
      selectedBarber,
      selectedDate,
      selectedSlot,
    });
  };

  const canContinue =
    !loadingBarbers && !loadingDates && !loadingSlots && !barberError && !dateError && !slotError &&
    hasValidServices &&
    !!selectedBarberId &&
    canBook(selectedBarber) &&
    !!selectedDate &&
    (selectedSlot?.isAvailable === true || selectedSlot?.canJoinQueue === true);

  const otherDates = checkOtherDates
    ? Array.from({ length: 30 }, (_, day) => karachiDate(Date.now() + day * 86400000))
      .filter(day => !availableDates.includes(day))
    : [];

  return {
    salon, totalAmount, totalDuration, selectedServices, hasValidServices,
    barbers, selectedBarber, selectedBarberId, reminding, remindMe,
    availableDates, selectedDate, checkOtherDates, otherDates,
    toggleOtherDates: () => setCheckOtherDates(value => !value),
    availableSlots, selectedSlot, canCheckQueue, slotMessage, suggestions,
    loadingBarbers, loadingDates, loadingSlots, barberError, dateError, slotError, retry,
    handleBarberSelect, handleDateSelect, handleSlotSelect, canContinue, handleContinue,
  };
}
