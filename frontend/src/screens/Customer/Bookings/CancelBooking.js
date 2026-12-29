import { ui } from '../../../theme/luxury';
import React, { useEffect, useRef, useState } from 'react';
import {
  Alert, View, Text, TextInput, Modal, TouchableOpacity, ActivityIndicator, StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import Colors from '../../../constants/Colors';
import useAuthStore from '../../../store/useAuthStore';
import bookingService from '../../../services/bookingService';
import { actionError } from '../../../services/appointmentActions';
import { accountId } from '../../../utils/noticeRoute';
import { openRebook } from '../../../utils/rebook';
import { STILL_SAVING, holdEdits } from '../../../utils/unsavedEdits';
import {
  REASON_MAX, cancelVerified, cleanReason, failureKind, previewText, readPreview, reasonOk, refundLine, resultText,
  sameTerms,
} from '../../../utils/cancellation';
import { toast } from '../../../utils/toast';
import ToastHost from '../../../components/shared/ToastHost';

// What happened to the deposit of a cancelled booking, read from the saved refund record.
export function RefundNote({ bookingId, account }) {
  const [note, setNote] = useState(null);
  useEffect(() => {
    let active = true;
    const token = useAuthStore.getState().token;
    bookingService.getRefundStatus(bookingId, token).then(reply => {
      if (active && accountId(useAuthStore.getState().user) === account && reply?.success === true) {
        setNote({ bookingId, line: refundLine(reply.data, bookingId) });
      }
    }).catch(() => {});
    return () => { active = false; };
  }, [bookingId, account]);
  return note?.bookingId === bookingId && note.line ? <Text style={styles.refund}>{note.line}</Text> : null;
}

const UNCERTAIN = 'Result uncertain: the cancellation could not be confirmed. ' +
  'Your booking may already be cancelled, so this request will not be ' +
  'sent again. Check My Bookings for the saved status and your deposit.';

// Cancel button and confirmation for one booking. The server decides what the
// customer gets back; this panel shows its preview first and its result after.
export default function CancelBooking({ bookingId, account, onChanged }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  // Set after a request that may have been saved, or was refused: this attempt is over.
  const [ended, setEnded] = useState('');
  const live = useRef(true);
  // The attempt being sent. It stays set once an attempt has ended.
  const lock = useRef(null);
  const subject = account + '/' + bookingId;
  const shown = useRef(subject);
  shown.current = subject;
  const reading = useRef(0);
  // The list refreshes only when the panel closes, so the result stays readable.
  const stale = useRef(false);

  useEffect(() => {
    live.current = true;
    return () => { live.current = false; reading.current++; };
  }, []);

  // Nothing read or written for one booking or account carries over to another.
  useEffect(() => {
    reading.current++;
    lock.current = null;
    stale.current = false;
    setOpen(false);
    setLoading(false);
    setBusy(false);
    setPreview(null);
    setReason('');
    setError('');
    setResult(null);
    setEnded('');
  }, [subject]);

  const here = () => live.current && shown.current === subject;
  // The session may refresh its token while a request is out; the account must stay the same.
  const current = () => here() && !!useAuthStore.getState().token &&
    accountId(useAuthStore.getState().user) === account;

  const load = async () => {
    const token = useAuthStore.getState().token;
    const mine = ++reading.current;
    const fresh = () => current() && reading.current === mine;
    setLoading(true);
    setError('');
    try {
      const [eligibility, estimate] = await Promise.all([
        bookingService.getCancellationEligibility(bookingId, token),
        bookingService.getRefundEstimate(bookingId, token),
      ]);
      if (!fresh()) return null;
      const next = eligibility?.success === true && estimate?.success === true
        ? readPreview(bookingId, eligibility.data, estimate.data) : null;
      if (!next) {
        setPreview(null);
        setError('Could not confirm the cancellation terms. Refresh them before cancelling.');
        return null;
      }
      setPreview(next);
      return next;
    } catch (err) {
      if (fresh()) { setPreview(null); setError(actionError(err)); }
      return null;
    } finally {
      if (here() && reading.current === mine) setLoading(false);
    }
  };

  const show = () => {
    if (!current() || lock.current) return;
    setResult(null);
    setEnded('');
    setReason('');
    setPreview(null);
    setOpen(true);
    load();
  };

  const close = () => {
    if (busy) return;
    reading.current++;
    lock.current = null;
    setLoading(false);
    setOpen(false);
    if (stale.current) { stale.current = false; onChanged?.(); }
  };

  // Opening a review request leaves Upcoming, which would remove this panel.
  useEffect(() => (open ? holdEdits(leave => {
    if (busy) {
      Alert.alert(...STILL_SAVING);
      return;
    }
    Alert.alert('Close the cancellation screen?', 'Opening the notification closes it. A booking you have not ' +
      'confirmed cancelling stays booked.', [
      { text: 'Keep it open', style: 'cancel' },
      { text: 'Close and open', onPress: () => { if (here()) { close(); leave(); } } },
    ]);
  }, 'review') : undefined));

  const confirm = async () => {
    if (lock.current || busy || ended || !preview?.eligible || !reasonOk(reason) || !current()) return;
    const attempt = {};
    lock.current = attempt;
    setBusy(true);
    let sent = false;
    let over = false;
    // An attempt that may have been saved, or was refused, is never sent again.
    const end = text => {
      over = true;
      if (!here()) return;
      // The list shows the saved state on close.
      stale.current = true;
      setPreview(null);
      setError('');
      setEnded(text);
    };
    try {
      // The terms can change between opening the panel and confirming (for example
      // when the appointment gets close). Ask again and let the customer re-read.
      const before = preview;
      const latest = await load();
      if (!current()) return;
      if (!latest || !sameTerms(before, latest)) {
        if (latest) setError('The cancellation terms changed. Read them again, then confirm.');
        return;
      }
      sent = true;
      const reply = await bookingService.cancelBooking(bookingId, cleanReason(reason), useAuthStore.getState().token);
      if (!current() || reply?.success !== true || !cancelVerified(bookingId, reply.data, latest)) {
        end(UNCERTAIN);
        return;
      }
      over = true;
      stale.current = true;
      setResult(reply.data);
      toast.success('Booking cancelled successfully.');
    } catch (err) {
      const kind = sent ? failureKind(err) : 'RETRY';
      if (kind === 'RETRY') { if (current()) setError(actionError(err)); }
      else end(kind === 'REFUSED' && current() ? actionError(err) : UNCERTAIN);
    } finally {
      if (lock.current === attempt) {
        if (!over) lock.current = null;
        if (here()) setBusy(false);
      }
    }
  };

  const bookAgain = async () => {
    const rebook = result?.rebook;
    setOpen(false);
    lock.current = null;
    stale.current = false;
    // Open the slot picker first; the card may leave the list once it refreshes.
    const signedIn = () => !!useAuthStore.getState().token && accountId(useAuthStore.getState().user) === account;
    await openRebook(rebook, useAuthStore.getState().token, signedIn);
    onChanged?.();
  };

  const blocked = preview && !preview.eligible;

  return (
    <>
      <TouchableOpacity style={styles.button} onPress={show} accessibilityRole="button">
        <Ionicons name="close-circle-outline" size={17} color={Colors.error} />
        <Text style={styles.buttonText}>Cancel booking</Text>
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <Text style={styles.title}>{result ? 'Booking cancelled' : ended ? 'Check My Bookings' : 'Cancel this booking?'}</Text>

            {result ? (
              <>
                <Text style={styles.body}>{resultText(result)}</Text>
                {result.isLateCancel === true && (
                  <Text style={styles.note}>This was counted as a late cancellation.</Text>
                )}
                <TouchableOpacity style={styles.primary} onPress={bookAgain}>
                  <Text style={styles.primaryText}>Book again</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.secondary} onPress={close}>
                  <Text style={styles.secondaryText}>Done</Text>
                </TouchableOpacity>
              </>
            ) : ended ? (
              <>
                <Text style={styles.body}>{ended}</Text>
                <TouchableOpacity style={styles.primary} onPress={close} disabled={busy}>
                  <Text style={styles.primaryText}>Close and refresh My Bookings</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                {loading && !preview ? <ActivityIndicator color={Colors.secondary} style={styles.spinner} /> : null}
                {preview ? (
                  <View style={[styles.terms, preview.forfeits && styles.warn]}>
                    <Text style={styles.body}>{previewText(preview)}</Text>
                  </View>
                ) : null}
                {!!error && <Text style={styles.error}>{error}</Text>}

                {!preview && !loading && !!error ? (
                  <TouchableOpacity style={styles.secondary} onPress={load}>
                    <Text style={styles.secondaryText}>Refresh</Text>
                  </TouchableOpacity>
                ) : null}

                {preview && !blocked ? (
                  <>
                    <Text style={styles.label}>Reason for cancelling</Text>
                    <TextInput
                      style={styles.input}
                      value={reason}
                      onChangeText={setReason}
                      multiline
                      maxLength={REASON_MAX}
                      editable={!busy}
                      placeholder="Tell the barber why"
                      placeholderTextColor={Colors.textMuted}
                    />
                    <TouchableOpacity
                      style={[styles.danger, (!reasonOk(reason) || busy) && styles.disabled]}
                      disabled={!reasonOk(reason) || busy}
                      onPress={confirm}
                    >
                      <Text style={styles.dangerText}>
                        {busy ? 'Cancelling...' : preview.forfeits ? 'Cancel and lose deposit' : 'Confirm cancellation'}
                      </Text>
                    </TouchableOpacity>
                  </>
                ) : null}

                <TouchableOpacity style={styles.secondary} onPress={close} disabled={busy}>
                  <Text style={styles.secondaryText}>{blocked || (!preview && !loading) ? 'Close' : 'Keep booking'}</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
        <ToastHost />
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 12,
    paddingVertical: 11, borderRadius: 10, borderWidth: 1, borderColor: Colors.error,
  },
  buttonText: { color: Colors.error, fontSize: 13, fontWeight: '700', marginLeft: 8 },
  backdrop: { flex: 1, backgroundColor: 'rgba(23,21,19,0.55)', justifyContent: 'center', padding: 22 },
  sheet: { borderRadius: 16, padding: 20, ...ui.sheet },
  title: { fontSize: 18, fontWeight: '700', color: Colors.primary, marginBottom: 12 },
  body: { fontSize: 13, lineHeight: 19, color: Colors.text },
  refund: { fontSize: 12, color: Colors.textSecondary, marginTop: 10 },
  note: { fontSize: 12, color: Colors.textSecondary, marginTop: 8 },
  terms: { padding: 12, marginBottom: 12, ...ui.ticket },
  warn: { backgroundColor: ui.c.error },
  spinner: { marginVertical: 18 },
  error: { color: Colors.error, fontSize: 12, marginBottom: 10 },
  label: { fontSize: 11, fontWeight: '700', color: Colors.textSecondary, marginBottom: 6 },
  input: {
    minHeight: 72, borderWidth: 1, borderColor: Colors.border, borderRadius: 10, padding: 10,
    color: Colors.text, textAlignVertical: 'top', marginBottom: 12,
  },
  primary: { paddingVertical: 13, marginTop: 16, ...ui.action },
  primaryText: { color: Colors.background, fontSize: 13, fontWeight: '700' },
  danger: {
    paddingVertical: 13,
    alignItems: 'center',
    minHeight: ui.minTouchSize,
    borderRadius: ui.radius.pill,
    justifyContent: "center",
    backgroundColor: ui.c.onError,
  },
  dangerText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  disabled: { opacity: 0.45 },
  secondary: { paddingVertical: 12, alignItems: 'center' },
  secondaryText: { color: Colors.textSecondary, fontSize: 13, fontWeight: '600' },
});
