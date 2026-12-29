import { bk, press } from '../../../constants/bookingTheme';
import BookingHeader from '../../../components/Customer/booking/BookingHeader';
import StatusSteps from '../../../components/Customer/booking/StatusSteps';
import SummaryRow from '../../../components/Customer/booking/SummaryRow';
import React from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import formatDuration from '../../../utils/formatDuration';
import { formatAmount } from '../../../utils/formatMoney';
import { sameMoney } from '../../../utils/redemption';
import { priceRows } from '../../../utils/pricing';
import RedeemPoints from '../../../components/Customer/RedeemPoints';
import DepositSheet from '../../../components/Customer/DepositSheet';
import QueueStatus from './QueueStatus';
import useBookingReview from '../../../hooks/useBookingReview';
import ToastHost from '../../../components/shared/ToastHost';

export { findExisting } from '../../../services/bookingRecovery';

const BookingReviewScreen = ({ navigation, route }) => {
  const {
    salon, selectedBarber, selectedDate, selectedSlot, selectedServices, totalAmount, totalDuration,
    token, offPeak, joiningQueue, submitted, isSubmitting, successModalVisible, bookingConfirmation,
    redemptionOn, redemption, quote, priceQuote, priceChange, display, removeService, checkDiscount,
    confirmDisabled, navigateToBookings, confirm, payOpen, closeDeposit, payDeposit, queue, rebook, closeQueue,
  } = useBookingReview({ navigation, route });

  const barberName =
    selectedBarber?.name ||
    selectedBarber?.fullName ||
    selectedBarber?.userId?.name ||
    'Selected barber';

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

  // What happens after sending, in the order the customer will see it.
  const status = bookingConfirmation?.status;
  const stages = status === 'PENDING_BARBER_APPROVAL'
    ? ['Deposit recorded', 'Barber confirms', 'Booking confirmed']
    : ['Request sent', 'Barber accepts', 'You pay the deposit', 'Booking confirmed'];

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={bk.c.background} />
      <BookingHeader title="Review your request" step={4} onBack={() => navigation.goBack()} disabled={isSubmitting} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <View style={styles.card}>
          <SummaryRow icon="storefront-outline" label="Salon"
            value={[salon?.name || 'Selected salon', salon?.area || salon?.city || salon?.address].filter(Boolean).join(', ')} />
          <SummaryRow icon="person-outline" label="Barber" value={barberName} />
          <SummaryRow icon="calendar-outline" label="Date" value={formatDate(selectedDate)} />
          <SummaryRow icon="time-outline" label="Time"
            value={(selectedSlot?.startTime || 'Not selected') + (selectedSlot?.endTime ? ` – ${selectedSlot.endTime}` : '')} />
          <SummaryRow icon="hourglass-outline" label="Duration" value={formatDuration(totalDuration)} />
        </View>

        <View style={styles.card}>
          <View style={styles.cardHead}>
            <Text style={styles.cardTitle}>{selectedServices.length === 1 ? 'Service' : 'Services'}</Text>
            <Pressable onPress={() => navigation.goBack()} style={press(styles.editButton)} disabled={isSubmitting}
              accessibilityRole="button" accessibilityLabel="Change selections">
              <Text style={styles.link}>Edit</Text>
            </Pressable>
          </View>

          {selectedServices.length === 0 ? (
            <View>
              <Text style={styles.muted}>No services selected.</Text>
              <Pressable accessibilityRole="button" style={press(styles.editButton)} onPress={() => navigation.goBack()}>
                <Text style={styles.link}>Add services</Text>
              </Pressable>
            </View>
          ) : (
            selectedServices.map((service) => {
              const serviceId = service._id || service.id;
              return (
                <View key={serviceId} style={styles.service}>
                  <View style={styles.flex}>
                    <Text style={styles.label}>{service.name || 'Service'}</Text>
                    <Text style={styles.muted}>{formatDuration(service.durationMinutes)}</Text>
                  </View>
                  <Text style={styles.servicePrice}>Rs. {formatAmount(service.price)}</Text>
                  <Pressable
                    accessibilityLabel={'Remove ' + (service.name || 'service')} accessibilityRole="button"
                    onPress={() => removeService(serviceId)} hitSlop={10} style={press(styles.removeButton)}
                    disabled={isSubmitting || submitted}
                  >
                    <Ionicons name="close-circle-outline" size={22} color={bk.c.muted} />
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
              ? <ActivityIndicator color={bk.c.gold} />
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
            color={bk.c.gold}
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
            <Ionicons name="alert-circle-outline" size={18} color={bk.c.gold} />
            <Text style={styles.noteText}>This slot is at the end of the barber's working day. The barber may decline this request.</Text>
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.bottomBar}>
        <View style={styles.totalRow}>
          <Text style={styles.muted}>{quote ? 'TOTAL AFTER POINTS' : 'TOTAL AMOUNT'}</Text>
          <Text style={styles.bottomPrice}>Rs. {formatAmount(display ? display.totalAmount : totalAmount)}</Text>
        </View>
        <Pressable accessibilityRole="button"
          style={press([styles.confirmButton, confirmDisabled && styles.disabledButton])}
          disabled={confirmDisabled}
          onPress={confirm}
        >
          {isSubmitting ? (
            <ActivityIndicator color={bk.c.onGold} size="small" />
          ) : (
            <Text style={styles.confirmButtonText}>
              {submitted ? 'My bookings' : priceChange ? 'Confirm new price' : joiningQueue ? 'Request queue' : offPeak ? 'Pay deposit' : 'Confirm booking request'}
            </Text>
          )}
        </Pressable>
      </View>

      {offPeak && !submitted && (
        <DepositSheet
          visible={payOpen}
          amount={display?.depositAmount}
          busy={isSubmitting}
          onClose={closeDeposit}
          onPay={payDeposit}
        />
      )}

      {queue && <QueueStatus token={token} entry={queue} onRebook={rebook} close={closeQueue} />}
      {/* Booking success modal */}
      <Modal
        visible={successModalVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => {}}
      >
        <View style={styles.modalOverlay}>
          <ScrollView style={styles.successModal} contentContainerStyle={styles.successContent}>
            <View style={styles.successIcon}>
              <Ionicons name={status === 'CONFIRMED' ? 'checkmark' : 'hourglass-outline'} size={32} color={bk.c.onGold} />
            </View>

            <Text style={styles.muted}>BOOKING SUBMITTED</Text>
            <Text style={styles.successTitle}>{status === 'CONFIRMED' ? 'Booking confirmed' : 'Request sent'}</Text>
            <Text style={styles.successDescription}>
              {status === 'PENDING_BARBER_APPROVAL'
                ? 'Awaiting barber approval. The simulated deposit has already been recorded.'
                : status === 'CONFIRMED'
                  ? 'Your appointment is confirmed.'
                  : 'Your booking request has been sent to the barber.'}
            </Text>

            {!!bookingConfirmation?.appointmentCode && (
              <View style={styles.codeBox}>
                <Text style={styles.muted}>Appointment code</Text>
                <Text selectable style={styles.code}>{bookingConfirmation.appointmentCode}</Text>
              </View>
            )}

            <StatusSteps steps={stages} current={status === 'CONFIRMED' ? stages.length : 1} />

            <Text style={styles.acceptanceText}>
              {status === 'PENDING_BARBER_APPROVAL'
                ? (Number.isFinite(bookingConfirmation.depositAmount)
                  ? 'Deposit paid: Rs ' + formatAmount(bookingConfirmation.depositAmount) + '. No further payment is due. The barber will confirm your visit.'
                  : 'Do not pay another deposit. Check My Bookings for updates.')
                : bookingConfirmation?.message || 'Check My Bookings for updates.'}
              {bookingConfirmation?.points > 0 && (offPeak
                ? ` ${bookingConfirmation.points} points were used.`
                : ` ${bookingConfirmation.points} points will be used when you pay the deposit.`)}
            </Text>

            <Pressable accessibilityRole="button" style={press(styles.modalButton)} onPress={navigateToBookings}>
              <Text style={styles.confirmButtonText}>View my bookings</Text>
            </Pressable>
          </ScrollView>
        </View>
        <ToastHost />
      </Modal>
    </View>
  );
};

const { c, spacing: p, radius: r, minTouchSize } = bk;
const styles = StyleSheet.create({
  container: bk.screen,
  scrollContent: bk.content,
  flex: { flex: 1, gap: p.xs },
  card: { ...bk.card, paddingHorizontal: p.lg, paddingVertical: p.sm },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTitle: bk.heading,
  label: bk.label,
  muted: bk.muted,
  link: bk.link,
  secondaryText: { ...bk.muted, marginTop: p.sm },
  editButton: { minHeight: minTouchSize, minWidth: minTouchSize, justifyContent: 'center', alignItems: 'flex-end' },
  service: { flexDirection: 'row', alignItems: 'center', gap: p.sm, paddingVertical: p.sm,
    borderTopWidth: 1, borderColor: c.border },
  servicePrice: { ...bk.price, maxWidth: '40%' },
  removeButton: { width: 40, height: minTouchSize, alignItems: 'center', justifyContent: 'center' },
  priceCard: { ...bk.card, padding: p.lg },
  priceCardTitle: { ...bk.heading, marginBottom: p.md },
  priceRow: { flexDirection: 'row', justifyContent: 'space-between', gap: p.md, marginBottom: p.sm },
  priceLabel: { ...bk.muted, flex: 1 },
  priceValue: { ...bk.label, maxWidth: '55%', textAlign: 'right' },
  priceDivider: { height: 1, backgroundColor: c.border, marginVertical: p.sm },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: p.md },
  totalLabel: bk.label,
  totalValue: bk.heading,
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: p.sm },
  noteText: { ...bk.muted, flex: 1 },
  bottomBar: bk.footer,
  bottomPrice: { ...bk.heading, color: c.goldSoft },
  confirmButton: bk.primary,
  confirmButtonText: bk.primaryText,
  disabledButton: bk.off,

  modalOverlay: { flex: 1, backgroundColor: c.scrim, justifyContent: 'center', alignItems: 'center', paddingHorizontal: p.xl },
  successModal: { ...bk.card, width: '100%', maxWidth: 420, maxHeight: '92%', flexGrow: 0, borderColor: c.gold },
  successContent: { alignItems: 'center', padding: p.xl, gap: p.md },
  successIcon: { width: 64, height: 64, borderRadius: r.pill, backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center' },
  successTitle: { ...bk.title, textAlign: 'center' },
  successDescription: { ...bk.body, textAlign: 'center' },
  codeBox: { alignSelf: 'stretch', alignItems: 'center', padding: p.md, borderRadius: r.md,
    borderWidth: 1, borderStyle: 'dashed', borderColor: c.gold },
  code: { ...bk.title, color: c.goldSoft, letterSpacing: 1 },
  acceptanceText: { ...bk.muted, textAlign: 'center' },
  modalButton: { ...bk.primary, alignSelf: 'stretch' },
});

export default BookingReviewScreen;
