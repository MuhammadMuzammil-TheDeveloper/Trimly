
import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  AppState,
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { useIsFocused } from '@react-navigation/native';
import Colors from '../../../constants/Colors';
import bookingService, { slotOptions, rankBarbers } from '../../../services/bookingService';
import useAuthStore from '../../../store/useAuthStore';
import { getBarberSocket } from '../../../services/barberSocket';

import { karachiDate } from '../../../utils/bookingUtils';
import useSuggestedSlots from '../../../hooks/useSuggestedSlots';
import SuggestedTimes from '../../../components/shared/SuggestedTimes';

const heading = barber => ({ available: 'Available', onBreak: 'On break', onLeave: 'On leave' })[barber.group];
const canBook = barber => !!barber && barber.isAvailable === true && !barber.currentBreak;

const availabilityLabel = barber => {
  const info = barber.recommendation?.availability;
  if (barber.currentBreak) return barber.currentBreak.endTime ? 'Back at ' + barber.currentBreak.endTime : 'On break';
  if (barber.group === 'onLeave') {
    const back = info?.backOn ? 'Back ' + info.backOn + (info.backAt ? ' at ' + info.backAt : '') : 'On leave';
    return back + (canBook(barber) ? ' · Book ahead' : '');
  }
  if (!canBook(barber)) return 'Unavailable';
  return info?.bookingFlow === 'OFF_PEAK' ? 'Off-peak · Barber confirms later' : 'Available';
};

const BookingDetailsScreen = ({ navigation, route }) => {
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

  const formatDate = (dateString) => {
    const date = new Date(`${dateString}T00:00:00Z`);

    return {
      day: date.toLocaleDateString('en-US', {
        weekday: 'short',
        timeZone: 'UTC',
      }),
      number: date.getUTCDate(),
      month: date.toLocaleDateString('en-US', {
        month: 'short',
        timeZone: 'UTC',
      }),
    };
  };

  const getBarberName = (barber) =>
    barber?.name ||
    barber?.fullName ||
    barber?.userId?.name ||
    'Barber';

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

  const formatAmount = (amount) =>
    Number(amount || 0).toLocaleString();

  const canContinue =
    !loadingBarbers && !loadingDates && !loadingSlots && !barberError && !dateError && !slotError &&
    hasValidServices &&
    !!selectedBarberId &&
    canBook(selectedBarber) &&
    !!selectedDate &&
    (selectedSlot?.isAvailable === true || selectedSlot?.canJoinQueue === true);

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          onPress={() => navigation.goBack()}
          style={styles.backButton}
        >
          <Ionicons
            name="arrow-back"
            size={22}
            color={Colors.primary}
          />
        </Pressable>

        <View>
          <Text style={styles.headerEyebrow}>
            YOUR APPOINTMENT
          </Text>
          <Text style={styles.headerTitle}>
            Booking details
          </Text>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {/* Salon summary */}
        <View style={styles.salonCard}>
          <View style={styles.salonIcon}>
            <Ionicons
              name="storefront-outline"
              size={22}
              color={Colors.secondary}
            />
          </View>

          <View style={styles.salonInfo}>
            <Text style={styles.salonName}>
              {salon?.name || 'Selected salon'}
            </Text>

            <Text style={styles.salonLocation}>
              {salon?.area ||
                salon?.city ||
                salon?.address ||
                'Salon'}
            </Text>
          </View>

          <Text style={styles.serviceCount}>
            {selectedServices.length} services
          </Text>
        </View>

        {!hasValidServices && (
          <View style={styles.errorCard}>
            <Text style={styles.errorText}>
              Your selected services are incomplete. Please go back
              and select your services again.
            </Text>
          </View>
        )}

        {/* Barber selection */}
        <View style={styles.section}>
          <View style={styles.sectionHeading}>
            <View style={styles.stepNumber}>
              <Text style={styles.stepNumberText}>01</Text>
            </View>

            <View>
              <Text style={styles.sectionTitle}>
                Choose your barber
              </Text>
              <Text style={styles.sectionSubtitle}>
                Who would you like to book with?
              </Text>
            </View>
          </View>

          {loadingBarbers ? (
            <ActivityIndicator
              color={Colors.secondary}
              style={styles.loader}
            />
          ) : barberError ? (
            <Pressable accessibilityRole="button" onPress={retry}>
              <Text style={styles.emptyText}>{barberError} · Tap to retry</Text>
            </Pressable>
          ) : barbers.length === 0 ? (
            <Text style={styles.emptyText}>
              No barbers were found at this salon.
            </Text>
          ) : (
            barbers.map((barber, index) => {
              const barberId =
                barber?.barberProfileId || barber?._id;

              const isSelected =
                selectedBarberId === barberId;

              const isAvailable = canBook(barber);
              const onBreak = barber.currentBreak;
              const reason = barber.recommendation?.reasons?.[0];

              return (
                <View key={barberId}>
                {(index === 0 || heading(barbers[index - 1]) !== heading(barber))
                  ? <Text style={styles.sectionSubtitle}>{heading(barber)}</Text> : null}
                <Pressable
                  disabled={!isAvailable}
                  style={[
                    styles.barberCard,
                    isSelected && styles.selectedCard,
                    !isAvailable && styles.unavailableCard,
                  ]}
                  onPress={() => handleBarberSelect(barber)}
                >
                  <View style={styles.barberAvatar}>
                    <Ionicons
                      name="person-outline"
                      size={23}
                      color={Colors.secondary}
                    />
                  </View>

                  <View style={styles.barberInfo}>
                    <Text style={styles.barberName}>
                      {getBarberName(barber)}
                    </Text>

                    <Text style={styles.barberSpeciality}>
                      {barber?.specialties?.join(' • ') ||
                        barber?.specialization ||
                        'Professional barber'}
                    </Text>

                    <View style={styles.barberMeta}>
                      {typeof barber?.avgRating === 'number' && (
                        <View style={styles.ratingRow}>
                          <Ionicons
                            name="star"
                            size={12}
                            color={Colors.secondary}
                          />
                          <Text style={styles.ratingText}>
                            {barber.avgRating.toFixed(1)}
                          </Text>
                          {typeof barber?.ratingCount === 'number' && (
                            <Text style={styles.ratingCount}>
                              ({barber.ratingCount})
                            </Text>
                          )}
                        </View>
                      )}

                      <Text
                        style={[
                          styles.availabilityText,
                          !isAvailable && styles.unavailableText,
                        ]}
                      >
                        {availabilityLabel(barber)}
                      </Text>
                    </View>
                    {typeof reason === 'string' && reason ? <Text style={styles.barberSpeciality}>Recommended: {reason}</Text> : null}
                  </View>

                  <View
                    style={[
                      styles.radioCircle,
                      isSelected && styles.radioCircleActive,
                    ]}
                  >
                    {isSelected && (
                      <View style={styles.radioInner} />
                    )}
                  </View>
                </Pressable>
                {onBreak ? (
                  <Pressable accessibilityRole="button" disabled={!!reminding}
                    onPress={() => remindMe(barberId)}>
                    <Text style={styles.helperText}>
                      {onBreak.reason ? `${onBreak.reason}. ` : ''}Tap to be reminded when the break ends.
                    </Text>
                  </Pressable>
                ) : null}
                </View>
              );
            })
          )}
        </View>

        <Pressable accessibilityRole="button" onPress={retry} disabled={loadingBarbers || loadingDates || loadingSlots}>
          <Text style={styles.helperText}>Refresh availability</Text>
        </Pressable>

        {/* Date selection */}
        <View style={styles.section}>
          <View style={styles.sectionHeading}>
            <View style={styles.stepNumber}>
              <Text style={styles.stepNumberText}>02</Text>
            </View>

            <View>
              <Text style={styles.sectionTitle}>
                Choose a date
              </Text>
              <Text style={styles.sectionSubtitle}>
                Select an available appointment date.
              </Text>
            </View>
          </View>

          {!selectedBarber ? (
            <Text style={styles.helperText}>
              Select a barber to see available dates.
            </Text>
          ) : selectedBarber.isAvailable === false ? (
            <Text style={styles.emptyText}>
              This barber is currently unavailable.
            </Text>
          ) : !hasValidServices ? (
            <Text style={styles.emptyText}>
              Please select valid services before checking availability.
            </Text>
          ) : loadingDates ? (
            <ActivityIndicator
              color={Colors.secondary}
              style={styles.loader}
            />
          ) : dateError ? (
            <Pressable accessibilityRole="button" onPress={retry}>
              <Text style={styles.emptyText}>{dateError} · Tap to retry</Text>
            </Pressable>
          ) : availableDates.length === 0 ? (
            <Text style={styles.emptyText}>
              No available dates found for this barber and service
              combination.
            </Text>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.dateList}
            >
              {availableDates.map((date) => {
                const dateInfo = formatDate(date);
                const isSelected = selectedDate === date;

                return (
                  <Pressable
                    key={date}
                    style={[
                      styles.dateCard,
                      isSelected && styles.selectedDateCard,
                    ]}
                    onPress={() => handleDateSelect(date)}
                  >
                    <Text
                      style={[
                        styles.dateDay,
                        isSelected && styles.selectedDateText,
                      ]}
                    >
                      {dateInfo.day}
                    </Text>

                    <Text
                      style={[
                        styles.dateNumber,
                        isSelected && styles.selectedDateText,
                      ]}
                    >
                      {dateInfo.number}
                    </Text>

                    <Text
                      style={[
                        styles.dateMonth,
                        isSelected && styles.selectedDateText,
                      ]}
                    >
                      {dateInfo.month}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
          {canCheckQueue && availableDates.length < 30 && !!selectedBarber && !loadingDates && !dateError && (
            <View>
              <Pressable accessibilityRole="button" onPress={() => setCheckOtherDates(value => !value)}>
                <Text style={styles.helperText}>
                  {checkOtherDates ? 'Hide other dates' : 'Check another date for queue places'}
                </Text>
              </Pressable>
              {checkOtherDates && <>
                <Text style={styles.sectionSubtitle}>These dates have no listed openings. Tap one to check for a queue.</Text>
                <ScrollView horizontal contentContainerStyle={styles.dateList}>
                  {Array.from({ length: 30 }, (_, day) => karachiDate(Date.now() + day * 86400000))
                    .filter(day => !availableDates.includes(day)).map(day => (
                      <Pressable key={day} accessibilityRole="button" onPress={() => handleDateSelect(day)}
                        style={[styles.dateCard, selectedDate === day && styles.selectedDateCard]}>
                        <Text style={[styles.dateMonth, selectedDate === day && styles.selectedDateText]}>
                          {formatDate(day).month}
                        </Text>
                        <Text style={[styles.dateNumber, selectedDate === day && styles.selectedDateText]}>
                          {day.slice(-2)}
                        </Text>
                      </Pressable>
                    ))}
                </ScrollView>
              </>}
            </View>
          )}
        </View>

        {/* Time selection */}
        <View style={styles.section}>
          <View style={styles.sectionHeading}>
            <View style={styles.stepNumber}>
              <Text style={styles.stepNumberText}>03</Text>
            </View>

            <View>
              <Text style={styles.sectionTitle}>
                Choose a time
              </Text>
              <Text style={styles.sectionSubtitle}>
                Pick your preferred available time.
              </Text>
            </View>
          </View>

          {!selectedDate ? (
            <Text style={styles.helperText}>
              Select a date to see available time slots.
            </Text>
          ) : loadingSlots ? (
            <ActivityIndicator
              color={Colors.secondary}
              style={styles.loader}
            />
          ) : slotError ? (
            <Pressable accessibilityRole="button" onPress={retry}>
              <Text style={styles.emptyText}>{slotError} · Tap to retry</Text>
            </Pressable>
          ) : availableSlots.length === 0 ? (
            <Text style={styles.emptyText}>
              {slotMessage || 'No available time slots for this date.'}
            </Text>
          ) : (
            <>
            <SuggestedTimes
              view={suggestions.view}
              loading={suggestions.loading}
              error={suggestions.error}
              onRetry={suggestions.retry}
              selected={selectedSlot}
              onSelect={handleSlotSelect}
            />
            <View style={styles.slotGrid}>
              {availableSlots.map((slot) => {
                const isSelected =
                  selectedSlot?.startTime === slot.startTime;

                return (
                  <Pressable
                    key={`${slot.startTime}-${slot.endTime}`}
                    style={[
                      styles.slotCard,
                      !slot.isAvailable && !slot.canJoinQueue && styles.unavailableCard,
                      isSelected && styles.selectedSlotCard,
                    ]}
                    disabled={!slot.isAvailable && !slot.canJoinQueue}
                    accessibilityRole="button"
                    onPress={() => handleSlotSelect(slot)}
                  >
                    <Text
                      style={[
                        styles.slotText,
                        isSelected && styles.selectedSlotText,
                      ]}
                    >
                      {slot.startTime}
                    </Text>
                    {!slot.isAvailable && (
                      <Text style={[styles.slotText, isSelected && styles.selectedSlotText]}>
                        {slot.canJoinQueue ? 'Queue' : slot.unavailableReason === 'BARBER_ON_BREAK' ? 'Break' : 'Unavailable'}
                      </Text>
                    )}
                    {slot.endsAfterClosing && slot.isAvailable ? (
                      <Text style={[styles.slotText, isSelected && styles.selectedSlotText]}>Late</Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
            </>
          )}
        </View>

        {[...new Set(availableSlots.filter(slot => !slot.isAvailable && !slot.canJoinQueue && slot.message)
          .map(slot => slot.message))].map(message => (
          <Text key={message} style={styles.helperText}>{message}</Text>
        ))}
        {selectedSlot?.endsAfterClosing && (
          <Text style={styles.helperText}>This slot is at the end of the barber's working day. The barber may decline this request.</Text>
        )}
        {selectedSlot?.canJoinQueue && (
          <Text style={styles.helperText}>This time is held. You can request a place in the queue.</Text>
        )}
        {selectedSlot?.bookingFlow === 'OFF_PEAK' && (
          <Text style={styles.helperText}>Off-peak booking. The deposit is recorded when you submit your request and is not refunded if you cancel.</Text>
        )}

        {/* Summary */}
        <View style={styles.summaryCard}>
          <Text style={styles.summaryTitle}>
            Appointment summary
          </Text>

          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Services</Text>
            <Text style={styles.summaryValue}>
              {selectedServices.length} selected
            </Text>
          </View>

          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Total duration</Text>
            <Text style={styles.summaryValue}>
              {totalDuration || 0} minutes
            </Text>
          </View>

          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Estimated total</Text>
            <Text style={styles.summaryPrice}>
              Rs. {formatAmount(totalAmount)}
            </Text>
          </View>

          {selectedBarber && (
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Barber</Text>
              <Text style={styles.summaryValue}>
                {getBarberName(selectedBarber)}
              </Text>
            </View>
          )}

          {selectedDate && (
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Date</Text>
              <Text style={styles.summaryValue}>
                {selectedDate}
              </Text>
            </View>
          )}

          {selectedSlot && (
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Time</Text>
              <Text style={styles.summaryValue}>
                {selectedSlot.startTime} - {selectedSlot.endTime}
              </Text>
            </View>
          )}
        </View>
      </ScrollView>

      {/* Bottom bar */}
      <View style={styles.bottomBar}>
        <View>
          <Text style={styles.bottomLabel}>
            ESTIMATED TOTAL
          </Text>
          <Text style={styles.bottomPrice}>
            Rs. {formatAmount(totalAmount)}
          </Text>
        </View>

        <Pressable
          style={[
            styles.continueButton,
            !canContinue && styles.disabledButton,
          ]}
          disabled={!canContinue}
          onPress={handleContinue}
        >
          <Text style={styles.continueButtonText}>
            Continue
          </Text>
          <Ionicons
            name="arrow-forward"
            size={17}
            color={Colors.white}
          />
        </Pressable>
      </View>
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
  headerEyebrow: {
    fontSize: 10,
    letterSpacing: 2,
    color: Colors.secondary,
    fontWeight: '700',
  },
  headerTitle: {
    fontSize: 23,
    color: Colors.primary,
    fontWeight: '700',
    marginTop: 3,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingBottom: 35,
  },
  salonCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    padding: 15,
    borderRadius: 14,
    marginBottom: 27,
  },
  salonIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  salonInfo: {
    flex: 1,
    marginLeft: 12,
  },
  salonName: {
    color: Colors.primary,
    fontSize: 15,
    fontWeight: '700',
  },
  salonLocation: {
    color: Colors.textSecondary,
    fontSize: 12,
    marginTop: 4,
  },
  serviceCount: {
    color: Colors.primary,
    fontSize: 10,
    fontWeight: '600',
  },
  section: {
    marginBottom: 30,
  },
  sectionHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 17,
  },
  stepNumber: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  stepNumberText: {
    color: Colors.white,
    fontSize: 12,
    fontWeight: '700',
  },
  sectionTitle: {
    color: Colors.primary,
    fontSize: 17,
    fontWeight: '700',
  },
  sectionSubtitle: {
    color: Colors.textSecondary,
    fontSize: 12,
    marginTop: 4,
  },
  loader: {
    marginVertical: 22,
  },
  emptyText: {
    color: Colors.textSecondary,
    fontSize: 13,
    paddingVertical: 15,
  },
  helperText: {
    color: Colors.textMuted,
    fontSize: 13,
    paddingVertical: 12,
  },
  errorCard: {
    backgroundColor: Colors.surfaceSecondary,
    padding: 13,
    borderRadius: 10,
    marginBottom: 20,
  },
  errorText: {
    color: Colors.primary,
    fontSize: 12,
    lineHeight: 18,
  },
  barberCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    padding: 13,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 10,
  },
  selectedCard: {
    borderColor: Colors.secondary,
    backgroundColor: Colors.surfaceSecondary,
  },
  unavailableCard: {
    opacity: 0.5,
  },
  barberAvatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  barberInfo: {
    flex: 1,
    marginLeft: 12,
  },
  barberName: {
    color: Colors.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  barberSpeciality: {
    color: Colors.textSecondary,
    fontSize: 11,
    marginTop: 4,
  },
  barberMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    marginTop: 6,
    gap: 10,
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  ratingText: {
    color: Colors.primary,
    fontSize: 11,
    fontWeight: '600',
  },
  ratingCount: {
    color: Colors.textSecondary,
    fontSize: 10,
  },
  availabilityText: {
    color: '#287A4B',
    fontSize: 10,
    fontWeight: '600',
  },
  unavailableText: {
    color: '#A14A43',
  },
  radioCircle: {
    width: 21,
    height: 21,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioCircleActive: {
    borderColor: Colors.secondary,
  },
  radioInner: {
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: Colors.secondary,
  },
  dateList: {
    paddingRight: 5,
  },
  dateCard: {
    width: 65,
    paddingVertical: 13,
    alignItems: 'center',
    backgroundColor: Colors.white,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: Colors.border,
    marginRight: 9,
  },
  selectedDateCard: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  dateDay: {
    fontSize: 11,
    color: Colors.textSecondary,
  },
  dateNumber: {
    fontSize: 21,
    fontWeight: '700',
    color: Colors.primary,
    marginVertical: 5,
  },
  dateMonth: {
    fontSize: 11,
    color: Colors.textSecondary,
  },
  selectedDateText: {
    color: Colors.white,
  },
  slotGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  slotCard: {
    minWidth: '30%',
    paddingHorizontal: 13,
    paddingVertical: 13,
    alignItems: 'center',
    backgroundColor: Colors.white,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  selectedSlotCard: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  slotText: {
    color: Colors.primary,
    fontSize: 12,
    fontWeight: '600',
  },
  selectedSlotText: {
    color: Colors.white,
  },
  summaryCard: {
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: 14,
    padding: 17,
    marginBottom: 10,
  },
  summaryTitle: {
    color: Colors.primary,
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 15,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  summaryLabel: {
    color: Colors.textSecondary,
    fontSize: 12,
  },
  summaryValue: {
    color: Colors.primary,
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
    textAlign: 'right',
    marginLeft: 12,
  },
  summaryPrice: {
    color: Colors.primary,
    fontSize: 14,
    fontWeight: '700',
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
  continueButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    paddingHorizontal: 22,
    paddingVertical: 15,
    borderRadius: 10,
    gap: 10,
  },
  disabledButton: {
    opacity: 0.4,
  },
  continueButtonText: {
    color: Colors.white,
    fontSize: 13,
    fontWeight: '700',
  },
});

export default BookingDetailsScreen;
