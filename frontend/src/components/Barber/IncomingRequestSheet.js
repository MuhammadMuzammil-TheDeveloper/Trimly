import React, { useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import { bk, press } from '../../constants/bookingTheme';
import { t } from '../../utils/barberText';
import ToastHost from '../shared/ToastHost';

const REASONS = ['Busy with another customer', 'Not available at this time', 'My shift is ending'];

// The large alert for a new request: it can be answered from any screen.
export default function IncomingRequestSheet({ request, time, waiting, working, onAccept, onReject, onLater, onDetails }) {
  const insets = useSafeAreaInsets();
  // Rejecting takes a second step, so a stray tap during a haircut cannot do it.
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const services = (request.services || []).map(service => service.name).filter(Boolean).join(', ');
  const name = request.customer?.name || t('Customer');
  const button = (label, onPress, quiet, busy, disabled) => (
    <Pressable style={press([quiet ? styles.quiet : bk.primary, styles.button, disabled && bk.off])} onPress={onPress}
      disabled={!!working || disabled} accessibilityRole="button" accessibilityState={{ busy: !!busy, disabled: !!disabled }}>
      {busy ? <ActivityIndicator size="small" color={bk.c.text} />
        : <Text style={quiet ? styles.quietText : bk.primaryText}>{label}</Text>}
    </Pressable>
  );
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onLater}>
      <View style={styles.shade}>
        <View style={[styles.sheet, { paddingBottom: insets.bottom + bk.spacing.lg }]} accessibilityViewIsModal>
          <View style={styles.row}>
            <View style={styles.flex}>
              <Text style={styles.title} accessibilityRole="header">{t('New booking request')}</Text>
              {waiting > 0 && <Text style={styles.muted}>{waiting} more waiting</Text>}
            </View>
            {!!time && <Text style={styles.timer} accessibilityLabel={`${time} left to answer`}>{time}</Text>}
            <Pressable style={press(styles.later)} onPress={onLater} accessibilityRole="button"
              accessibilityLabel="Answer later" hitSlop={8}>
              <Ionicons name="chevron-down" size={20} color={bk.c.text} />
            </Pressable>
          </View>

          <View style={[styles.card, styles.row]}>
            {request.customer?.profilePhoto
              ? <Image source={{ uri: request.customer.profilePhoto }} style={styles.avatar} />
              : <View style={[styles.avatar, styles.avatarEmpty]}><Ionicons name="person" size={20} color={bk.c.goldSoft} /></View>}
            <View style={styles.flex}>
              <Text style={styles.name} numberOfLines={1}>{name}</Text>
              {!!services && <Text style={styles.muted} numberOfLines={2}>{services}</Text>}
              <Text style={styles.when}>{request.date}, {request.startTime} - {request.endTime}</Text>
              {Number.isFinite(request.totalAmount) && <Text style={styles.price}>Rs. {request.totalAmount.toLocaleString()}</Text>}
              {!!request.exceedsWorkingHours && <Text style={styles.warning}>Ends after your working hours</Text>}
            </View>
          </View>

          {rejecting ? (
            <>
              <Text style={styles.name}>Why are you rejecting it?</Text>
              <View style={styles.chips}>
                {REASONS.map(item => (
                  <Pressable key={item} style={press([styles.chip, reason === item && styles.chipOn])}
                    onPress={() => setReason(item)} accessibilityRole="button" accessibilityState={{ selected: reason === item }}>
                    <Text style={styles.chipText}>{item}</Text>
                  </Pressable>
                ))}
              </View>
              <View style={styles.row}>
                {button('Go back', () => setRejecting(false), true)}
                {button('Reject request', () => onReject(reason), false, working === 'REJECT', !reason)}
              </View>
            </>
          ) : (
            <View style={styles.row}>
              {button('Reject', () => setRejecting(true), true)}
              {button('Accept', onAccept, false, working === 'ACCEPT')}
            </View>
          )}
          <Pressable style={press(styles.details)} onPress={onDetails} accessibilityRole="button">
            <Text style={styles.detailsText}>View details</Text>
          </Pressable>
        </View>
      </View>
      <ToastHost />
    </Modal>
  );
}

const styles = StyleSheet.create({
  shade: { flex: 1, justifyContent: 'flex-end', backgroundColor: bk.c.scrim },
  sheet: { backgroundColor: bk.c.background, borderTopLeftRadius: 24, borderTopRightRadius: 24,
    padding: bk.spacing.lg, gap: bk.spacing.md },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: bk.spacing.md },
  title: { ...bk.title, fontSize: 19, lineHeight: 25 },
  muted: { ...bk.muted, fontSize: 12, lineHeight: 17 },
  timer: { ...bk.title, fontSize: 22, lineHeight: 28, color: bk.c.goldSoft, fontVariant: ['tabular-nums'] },
  later: { width: 40, height: 40, borderRadius: bk.radius.pill, alignItems: 'center', justifyContent: 'center',
    backgroundColor: bk.c.surface, borderWidth: 1, borderColor: bk.c.border },
  card: { ...bk.card, padding: bk.spacing.md, alignItems: 'flex-start' },
  avatar: { width: 48, height: 48, borderRadius: bk.radius.pill },
  avatarEmpty: { backgroundColor: bk.c.raised, alignItems: 'center', justifyContent: 'center' },
  name: { ...bk.label, fontSize: 14 },
  when: { ...bk.label, fontSize: 13, marginTop: bk.spacing.xs },
  price: { ...bk.price, fontSize: 14 },
  warning: { ...bk.muted, fontSize: 12, color: bk.c.danger },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: bk.spacing.sm },
  chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: bk.spacing.md, borderRadius: bk.radius.pill,
    backgroundColor: bk.c.surface, borderWidth: 1, borderColor: bk.c.border },
  chipOn: { ...bk.chosen },
  chipText: { ...bk.muted, fontSize: 12, color: bk.c.text },
  button: { flex: 1 },
  quiet: { minHeight: 52, alignItems: 'center', justifyContent: 'center', borderRadius: bk.radius.pill,
    backgroundColor: bk.c.surface, borderWidth: 1, borderColor: bk.c.border },
  quietText: { ...bk.label, color: bk.c.text },
  details: { minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  detailsText: { ...bk.link, fontSize: 13 },
});
