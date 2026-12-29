import React, { useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { bk, press } from '../../../constants/bookingTheme';
import useBookingSelection, { canBook } from '../../../hooks/useBookingSelection';
import { formatAmount } from '../../../utils/formatMoney';
import formatDuration from '../../../utils/formatDuration';
import SuggestedTimes from '../../../components/shared/SuggestedTimes';
import BookingHeader from '../../../components/Customer/booking/BookingHeader';
import { BarberAvatar, barberPhoto } from '../../../components/Customer/BarberCard';

const heading = barber => ({ available: 'Available', onBreak: 'On break', onLeave: 'On leave' })[barber.group];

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
    salon, totalAmount, totalDuration, selectedServices, hasValidServices,
    barbers, selectedBarber, selectedBarberId, reminding, remindMe,
    availableDates, selectedDate, checkOtherDates, otherDates, toggleOtherDates,
    availableSlots, selectedSlot, canCheckQueue, slotMessage, suggestions,
    loadingBarbers, loadingDates, loadingSlots, barberError, dateError, slotError, retry,
    handleBarberSelect, handleDateSelect, handleSlotSelect, canContinue, handleContinue,
  } = useBookingSelection({ navigation, route });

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

  // One decision per screen: the barber first, then the date and time. Both live on this
  // route, so moving between them never loses what was chosen.
  const [step, setStep] = useState(route.params?.preselectBarberId ? 'time' : 'barber');
  const onTime = step === 'time' && !!selectedBarber;
  const barberReady = hasValidServices && canBook(selectedBarber) && !loadingBarbers && !barberError;

  // The Android back button walks one step back before it leaves the screen.
  useEffect(() => {
    if (!onTime || !BackHandler) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!navigation.isFocused()) return false;
      setStep('barber');
      return true;
    });
    return () => sub.remove();
  }, [onTime]);

  const chooseBarber = (barber) => {
    setStep('barber');
    handleBarberSelect(barber);
  };

  const dateLabel = selectedDate ? `${formatDate(selectedDate).day} ${formatDate(selectedDate).number} ${formatDate(selectedDate).month}` : '';
  const serviceCount = `${selectedServices.length} ${selectedServices.length === 1 ? 'service' : 'services'}`;

  const refreshLink = (
    <Pressable accessibilityRole="button" style={press(styles.linkRow)} onPress={retry}
      disabled={loadingBarbers || loadingDates || loadingSlots}>
      <Ionicons name="refresh" size={16} color={bk.c.goldSoft} />
      <Text style={styles.link}>Refresh availability</Text>
    </Pressable>
  );

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={bk.c.background} />
      <BookingHeader title={onTime ? 'Pick a date and time' : 'Choose your barber'} step={onTime ? 3 : 2}
        onBack={onTime ? () => setStep('barber') : () => navigation.goBack()} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        <Text style={styles.muted}>
          {[salon?.name || 'Selected salon', serviceCount, totalDuration ? formatDuration(totalDuration) : ''].filter(Boolean).join(' · ')}
        </Text>

        {!hasValidServices && (
          <View style={styles.errorCard}>
            <Text style={styles.errorText}>
              Your selected services are incomplete. Please go back
              and select your services again.
            </Text>
          </View>
        )}

        {!onTime && (
          <>
            {loadingBarbers ? (
              <ActivityIndicator color={bk.c.gold} style={styles.loader} />
            ) : barberError ? (
              <Pressable accessibilityRole="button" onPress={retry}>
                <Text style={styles.empty}>{barberError} · Tap to retry</Text>
              </Pressable>
            ) : barbers.length === 0 ? (
              <Text style={styles.empty}>No barbers were found at this salon.</Text>
            ) : (
              barbers.map((barber, index) => {
                const barberId = barber?.barberProfileId || barber?._id;
                const isSelected = selectedBarberId === barberId;
                const isAvailable = canBook(barber);
                const onBreak = barber.currentBreak;
                const reason = barber.recommendation?.reasons?.[0];
                const skills = barber?.specialties?.join(', ') || barber?.specialization;

                return (
                  <View key={barberId} style={styles.group}>
                    {(index === 0 || heading(barbers[index - 1]) !== heading(barber))
                      ? <Text style={styles.groupTitle}>{heading(barber)}</Text> : null}
                    <Pressable
                      accessibilityRole="radio" accessibilityState={{ checked: isSelected, disabled: !isAvailable }}
                      disabled={!isAvailable}
                      style={press([styles.barber, !isAvailable && styles.off, isSelected && styles.chosen])}
                      onPress={() => chooseBarber(barber)}
                    >
                      <BarberAvatar name={getBarberName(barber)} photo={barberPhoto(barber)} size={54} />
                      <View style={styles.flex}>
                        <Text style={styles.label}>{getBarberName(barber)}</Text>
                        {!!skills && <Text style={styles.muted} numberOfLines={2}>{skills}</Text>}
                        {typeof barber?.avgRating === 'number' && (
                          <View style={styles.rating}>
                            <Ionicons name="star" size={13} color={bk.c.gold} />
                            <Text style={styles.muted}>
                              {barber.avgRating.toFixed(1)}
                              {typeof barber?.ratingCount === 'number' ? ` (${barber.ratingCount})` : ''}
                            </Text>
                          </View>
                        )}
                        <Text style={[styles.pill, !isAvailable && styles.pillOff]}>{availabilityLabel(barber)}</Text>
                        {typeof reason === 'string' && reason ? <Text style={styles.muted}>Recommended: {reason}</Text> : null}
                      </View>
                      <Ionicons name={isSelected ? 'checkmark-circle' : 'ellipse-outline'} size={25}
                        color={isSelected ? bk.c.gold : bk.c.muted} />
                    </Pressable>
                    {onBreak ? (
                      <Pressable accessibilityRole="button" style={press(styles.linkRow)} disabled={!!reminding}
                        onPress={() => remindMe(barberId)}>
                        <Ionicons name="notifications-outline" size={16} color={bk.c.goldSoft} />
                        <Text style={[styles.link, styles.flex]}>
                          {onBreak.reason ? `${onBreak.reason}. ` : ''}Tap to be reminded when the break ends.
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                );
              })
            )}
          </>
        )}

        {onTime && (
          <>
            <Pressable accessibilityRole="button" accessibilityLabel={`Change barber, ${getBarberName(selectedBarber)} is chosen`}
              style={press(styles.picked)} onPress={() => setStep('barber')}>
              <BarberAvatar name={getBarberName(selectedBarber)} photo={barberPhoto(selectedBarber)} size={40} />
              <Text style={[styles.label, styles.flex]}>{getBarberName(selectedBarber)}</Text>
              <Text style={styles.link}>Change</Text>
            </Pressable>

            <Text style={styles.sectionTitle} accessibilityRole="header">Date</Text>
            {selectedBarber.isAvailable === false ? (
              <Text style={styles.empty}>This barber is currently unavailable.</Text>
            ) : !hasValidServices ? (
              <Text style={styles.empty}>Please select valid services before checking availability.</Text>
            ) : loadingDates ? (
              <ActivityIndicator color={bk.c.gold} style={styles.loader} />
            ) : dateError ? (
              <Pressable accessibilityRole="button" onPress={retry}>
                <Text style={styles.empty}>{dateError} · Tap to retry</Text>
              </Pressable>
            ) : availableDates.length === 0 ? (
              <Text style={styles.empty}>No available dates found for this barber and service combination.</Text>
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dates}>
                {availableDates.map((date) => {
                  const dateInfo = formatDate(date);
                  const isSelected = selectedDate === date;
                  return (
                    <Pressable key={date} accessibilityRole="button" accessibilityState={{ selected: isSelected }}
                      style={press([styles.date, isSelected && styles.selected])} onPress={() => handleDateSelect(date)}>
                      <Text style={[styles.muted, isSelected && styles.onGold]}>{dateInfo.day}</Text>
                      <Text style={[styles.dateNumber, isSelected && styles.onGold]}>{dateInfo.number}</Text>
                      <Text style={[styles.muted, isSelected && styles.onGold]}>{dateInfo.month}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
            {canCheckQueue && availableDates.length < 30 && !loadingDates && !dateError && (
              <View>
                <Pressable accessibilityRole="button" style={press(styles.linkRow)} onPress={toggleOtherDates}>
                  <Text style={styles.link}>
                    {checkOtherDates ? 'Hide other dates' : 'Check another date for queue places'}
                  </Text>
                </Pressable>
                {checkOtherDates && <>
                  <Text style={styles.muted}>These dates have no listed openings. Tap one to check for a queue.</Text>
                  <ScrollView horizontal contentContainerStyle={styles.dates}>
                    {otherDates.map(day => (
                      <Pressable key={day} accessibilityState={{ selected: selectedDate === day }} accessibilityRole="button"
                        onPress={() => handleDateSelect(day)} style={press([styles.date, selectedDate === day && styles.selected])}>
                        <Text style={[styles.muted, selectedDate === day && styles.onGold]}>{formatDate(day).month}</Text>
                        <Text style={[styles.dateNumber, selectedDate === day && styles.onGold]}>{day.slice(-2)}</Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                </>}
              </View>
            )}

            <Text style={styles.sectionTitle} accessibilityRole="header">Time</Text>
            {!selectedDate ? (
              <Text style={styles.empty}>Select a date to see available time slots.</Text>
            ) : loadingSlots ? (
              <ActivityIndicator color={bk.c.gold} style={styles.loader} />
            ) : slotError ? (
              <Pressable accessibilityRole="button" onPress={retry}>
                <Text style={styles.empty}>{slotError} · Tap to retry</Text>
              </Pressable>
            ) : availableSlots.length === 0 ? (
              <Text style={styles.empty}>{slotMessage || 'No available time slots for this date.'}</Text>
            ) : (
              <>
                <SuggestedTimes view={suggestions.view} loading={suggestions.loading} error={suggestions.error}
                  onRetry={suggestions.retry} selected={selectedSlot} onSelect={handleSlotSelect} />
                <View style={styles.slots}>
                  {availableSlots.map((slot) => {
                    const isSelected = selectedSlot?.startTime === slot.startTime;
                    const closed = !slot.isAvailable && !slot.canJoinQueue;
                    return (
                      <Pressable
                        key={`${slot.startTime}-${slot.endTime}`}
                        style={press([styles.slot, closed && styles.off, isSelected && styles.selected])}
                        accessibilityState={{ selected: isSelected, disabled: closed }}
                        disabled={closed}
                        accessibilityRole="button"
                        onPress={() => handleSlotSelect(slot)}
                      >
                        <Text style={[styles.slotText, isSelected && styles.onGold]}>{slot.startTime}</Text>
                        {!slot.isAvailable && (
                          <Text style={[styles.slotNote, isSelected && styles.onGold]}>
                            {slot.canJoinQueue ? 'Queue' : slot.unavailableReason === 'BARBER_ON_BREAK' ? 'Break' : 'Unavailable'}
                          </Text>
                        )}
                        {slot.endsAfterClosing && slot.isAvailable ? (
                          <Text style={[styles.slotNote, isSelected && styles.onGold]}>Late</Text>
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>
              </>
            )}

            {[...new Set(availableSlots.filter(slot => !slot.isAvailable && !slot.canJoinQueue && slot.message)
              .map(slot => slot.message))].map(message => (
              <Text key={message} style={styles.muted}>{message}</Text>
            ))}
            {selectedSlot?.endsAfterClosing && (
              <Text style={styles.note}>This slot is at the end of the barber's working day. The barber may decline this request.</Text>
            )}
            {selectedSlot?.canJoinQueue && (
              <Text style={styles.note}>This time is held. You can request a place in the queue.</Text>
            )}
            {selectedSlot?.bookingFlow === 'OFF_PEAK' && (
              <Text style={styles.note}>Off-peak booking. The deposit is recorded when you submit your request and is not refunded if you cancel.</Text>
            )}
            {refreshLink}
          </>
        )}
      </ScrollView>

      <View style={styles.footer}>
        <View style={styles.footerLine}>
          <Text style={[styles.muted, styles.flex]} accessibilityLiveRegion="polite">
            {onTime
              ? [dateLabel, selectedSlot ? `${selectedSlot.startTime} - ${selectedSlot.endTime}` : ''].filter(Boolean).join(', ') || 'Choose a date and time'
              : selectedBarber ? getBarberName(selectedBarber) : 'Choose a barber'}
          </Text>
          <Text style={styles.total}>Rs. {formatAmount(totalAmount)}</Text>
        </View>
        <Pressable accessibilityRole="button"
          style={press([styles.button, !(onTime ? canContinue : barberReady) && styles.buttonOff])}
          disabled={!(onTime ? canContinue : barberReady)}
          onPress={onTime ? handleContinue : () => setStep('time')}
        >
          <Text style={styles.buttonText}>Continue</Text>
        </Pressable>
      </View>
    </View>
  );
};

const { c, spacing: p, radius: r } = bk;
const styles = StyleSheet.create({
  container: bk.screen,
  content: bk.content,
  flex: { flex: 1, gap: p.xs },
  muted: bk.muted,
  label: bk.label,
  link: bk.link,
  linkRow: bk.linkRow,
  empty: { ...bk.body, paddingVertical: p.md },
  note: { ...bk.muted, ...bk.card, padding: p.md },
  loader: { marginVertical: p.xl },
  errorCard: { backgroundColor: c.error, padding: p.lg, borderRadius: r.md },
  errorText: { ...bk.type.body, color: c.onError },
  group: { gap: p.sm },
  groupTitle: { ...bk.label, color: c.muted },
  sectionTitle: { ...bk.heading, marginTop: p.sm },
  barber: { ...bk.card, flexDirection: 'row', alignItems: 'center', gap: p.md, padding: p.md },
  chosen: bk.chosen,
  off: bk.off,
  rating: { flexDirection: 'row', alignItems: 'center', gap: p.xs },
  pill: { ...bk.type.caption, alignSelf: 'flex-start', color: c.onSuccess, backgroundColor: c.success,
    paddingHorizontal: p.sm, paddingVertical: 2, borderRadius: r.sm, overflow: 'hidden' },
  pillOff: { color: c.onError, backgroundColor: c.error },
  picked: { ...bk.card, flexDirection: 'row', alignItems: 'center', gap: p.md, padding: p.md, minHeight: bk.minTouchSize },
  selected: { backgroundColor: c.fill, borderColor: c.gold },
  onGold: { color: c.onGold },
  dates: { gap: p.sm, paddingVertical: p.xs },
  date: { ...bk.card, minWidth: 64, alignItems: 'center', paddingVertical: p.md, paddingHorizontal: p.sm },
  dateNumber: bk.title,
  slots: { flexDirection: 'row', flexWrap: 'wrap', gap: p.sm },
  slot: { ...bk.field, alignItems: 'center', justifyContent: 'center', width: '31%', flexGrow: 1, padding: p.sm },
  slotText: bk.label,
  slotNote: bk.muted,
  footer: bk.footer,
  footerLine: { flexDirection: 'row', alignItems: 'center', gap: p.md },
  total: bk.heading,
  button: bk.primary,
  buttonOff: bk.off,
  buttonText: bk.primaryText,
});

export default BookingDetailsScreen;
