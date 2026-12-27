import { ui, touch } from '../../../theme/luxury';
import { SafeAreaView } from 'react-native-safe-area-context';
import React from 'react';
import { ActivityIndicator, Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Colors from '../../../constants/Colors';
import useBookingSelection, { canBook } from '../../../hooks/useBookingSelection';
import { formatAmount } from '../../../utils/formatMoney';
import SuggestedTimes from '../../../components/shared/SuggestedTimes';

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

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={ui.c.chrome} />
      <SafeAreaView edges={['top']} style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" style={touch(styles.backButton)}
          onPress={() => navigation.goBack()} >
          <Ionicons name="arrow-back" size={23} color={ui.c.onChrome} />
        </Pressable>
        <Text style={styles.headerTitle} accessibilityRole="header">Booking details</Text>
      </SafeAreaView>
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
              color={ui.c.goldOnCard}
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
            {selectedServices.length} {selectedServices.length === 1 ? 'service' : 'services'}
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

            <View style={{ flex: 1 }}>
              <Text style={styles.sectionTitle}>
                Choose your barber
              </Text>

            </View>
          </View>

          {loadingBarbers ? (
            <ActivityIndicator
              color={ui.c.goldOnCard}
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
                  accessibilityRole="radio" accessibilityState={{ checked: isSelected, disabled: !isAvailable }}
                  disabled={!isAvailable}
                  style={touch([
                    styles.barberCard,
                    isSelected && styles.selectedCard,
                    !isAvailable && styles.unavailableCard,
                  ])}
                  onPress={() => handleBarberSelect(barber)}
                >
                  <View style={styles.barberAvatar}>
                    <Ionicons
                      name="person-outline"
                      size={23}
                      color={ui.c.goldOnCard}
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
                            color={ui.c.goldOnCard}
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

            <View style={{ flex: 1 }}>
              <Text style={styles.sectionTitle}>
                Choose a date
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
              color={ui.c.goldOnCard}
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
                    key={date} accessibilityRole="button" accessibilityState={{ selected: isSelected }}
                    style={touch([
                      styles.dateCard,
                      isSelected && styles.selectedDateCard,
                    ])}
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
              <Pressable accessibilityRole="button" onPress={toggleOtherDates}>
                <Text style={styles.helperText}>
                  {checkOtherDates ? 'Hide other dates' : 'Check another date for queue places'}
                </Text>
              </Pressable>
              {checkOtherDates && <>
                <Text style={styles.sectionSubtitle}>These dates have no listed openings. Tap one to check for a queue.</Text>
                <ScrollView horizontal contentContainerStyle={styles.dateList}>
                  {otherDates.map(day => (
                      <Pressable key={day} accessibilityState={{ selected: selectedDate === day }} accessibilityRole="button" onPress={() => handleDateSelect(day)}
                        style={touch([styles.dateCard, selectedDate === day && styles.selectedDateCard])}>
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

            <View style={{ flex: 1 }}>
              <Text style={styles.sectionTitle}>
                Choose a time
              </Text>

            </View>
          </View>

          {!selectedDate ? (
            <Text style={styles.helperText}>
              Select a date to see available time slots.
            </Text>
          ) : loadingSlots ? (
            <ActivityIndicator
              color={ui.c.goldOnCard}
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
                    style={touch([
                      styles.slotCard,
                      !slot.isAvailable && !slot.canJoinQueue && styles.unavailableCard,
                      isSelected && styles.selectedSlotCard,
                    ])}
                    accessibilityState={{ selected: isSelected, disabled: !slot.isAvailable && !slot.canJoinQueue }}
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
        <View style={{ flexShrink: 1 }}>
          <Text style={styles.bottomLabel}>
            ESTIMATED TOTAL
          </Text>
          <Text style={styles.bottomPrice}>
            Rs. {formatAmount(totalAmount)}
          </Text>
        </View>

        <Pressable accessibilityRole="button"
          style={touch([
            styles.continueButton,
            !canContinue && styles.disabledButton,
          ])}
          disabled={!canContinue}
          onPress={handleContinue}
        >
          <Text style={styles.continueButtonText}>
            Continue
          </Text>
          <Ionicons
            name="arrow-forward"
            size={17}
            color={ui.c.onAction}
          />
        </Pressable>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, ...ui.canvas },
  header: {
    ...ui.hero,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingBottom: 12,
    gap: 8,
  },
  backButton: ui.iconButton,
  headerTitle: { ...ui.type.heading, color: ui.c.onChrome, flexShrink: 1 },
  scrollContent: { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 32 },
  salonCard: { flexDirection: 'row', alignItems: 'center', padding: 15, marginBottom: 27, ...ui.card },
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
  salonName: { ...ui.label },
  salonLocation: { marginTop: 4, ...ui.muted },
  serviceCount: { ...ui.muted, maxWidth: "32%" },
  section: { marginBottom: 16 },
  sectionHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 17,
  },
  stepNumber: {
    width: 38,
    height: 38,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    ...ui.center,
    borderRadius: ui.radius.pill,
  },
  stepNumberText: {
    color: Colors.white,
    fontSize: 12,
    fontWeight: '700',
  },
  sectionTitle: ui.heading,
  sectionSubtitle: { ...ui.muted, marginVertical: 6 },
  loader: {
    marginVertical: 22,
  },
  emptyText: {
    color: Colors.textSecondary,
    fontSize: 13,
    paddingVertical: 15,
  },
  helperText: { paddingVertical: 12, ...ui.muted },
  errorCard: { backgroundColor: ui.c.error, padding: 14, borderRadius: 14 },
  errorText: { ...ui.type.body, color: ui.c.onError },
  barberCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 13,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 10,
    ...ui.card,
  },
  selectedCard: { backgroundColor: ui.c.card, borderColor: ui.c.goldOnCard },
  unavailableCard: { backgroundColor: ui.c.background, borderColor: ui.c.cardDivider },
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
  barberName: ui.label,
  barberSpeciality: { marginTop: 4, ...ui.muted },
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
  ratingText: { ...ui.label },
  ratingCount: { ...ui.muted },
  availabilityText: {
    ...ui.type.caption,
    color: ui.c.onSuccess,
    backgroundColor: ui.c.success,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    overflow: "hidden",
  },
  unavailableText: { color: ui.c.onError, backgroundColor: ui.c.error },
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
  dateList: { paddingVertical: 8, paddingHorizontal: 3 },
  dateCard: {
    paddingVertical: 13,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
    marginRight: 9,
    ...ui.card,
    minWidth: 65,
    paddingHorizontal: 8,
  },
  selectedDateCard: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  dateDay: ui.muted,
  dateNumber: {
    fontSize: 21,
    fontWeight: '700',
    color: Colors.primary,
    marginVertical: 5,
  },
  dateMonth: ui.muted,
  selectedDateText: {
    color: Colors.white,
  },
  slotGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  slotCard: { ...ui.field, ...ui.center, minWidth: "30%", padding: 10 },
  selectedSlotCard: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  slotText: { ...ui.type.caption, fontWeight: "700", color: ui.c.onCard },
  selectedSlotText: {
    color: Colors.white,
  },
  summaryCard: { padding: 17, marginBottom: 10, ...ui.ticket },
  summaryTitle: { color: Colors.primary, marginBottom: 15, ...ui.type.subheading },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  summaryLabel: ui.muted,
  summaryValue: { flexShrink: 1, textAlign: 'right', marginLeft: 12, ...ui.label },
  summaryPrice: {
    color: Colors.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  bottomBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 12,
    gap: 8,
    backgroundColor: ui.c.surface,
    borderTopWidth: 1,
    borderColor: ui.c.cardDivider,
  },
  bottomLabel: ui.muted,
  bottomPrice: { ...ui.type.subheading, color: ui.c.onCard },
  continueButton: {
    ...ui.action,
    flexDirection: "row",
    maxWidth: "56%",
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 6,
  },
  disabledButton: { opacity: 0.48 },
  continueButtonText: ui.actionText,
});

export default BookingDetailsScreen;
