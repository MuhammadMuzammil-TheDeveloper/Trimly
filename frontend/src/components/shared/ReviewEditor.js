import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Modal, Platform, Pressable,
  ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Colors from '../../constants/Colors';
import useAuthStore from '../../store/useAuthStore';
import reviewService, { canEdit, reviewAction } from '../../services/reviewService';
import { accountOf } from '../../utils/bookingUtils';
import { STILL_SAVING, holdEdits } from '../../utils/unsavedEdits';
import { messageOf } from '../../utils/responseUtils';

export default function ReviewEditor({ account, booking, review, close, refresh, saved }) {
  const [rating, setRating] = useState(review?.rating ?? 0);
  const [comment, setComment] = useState(review?.comment ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const bookingId = booking?._id || booking?.bookingId || review?.bookingId;
  const unchanged = review && rating === review.rating && comment.trim() === (review.comment ?? '');
  const disabled = busy || !rating || !!unchanged || uncertain;
  const current = () => mounted.current && account && accountOf(useAuthStore.getState()) === account &&
    !!useAuthStore.getState().token;

  const dismiss = () => {
    if (lock.current) return;
    close();
    if (uncertain) refresh();
  };

  // Opening a review request replaces this editor. Registered on every render, so it knows the latest text.
  const written = rating !== (review?.rating ?? 0) || comment !== (review?.comment ?? '');
  useEffect(() => holdEdits(leave => {
    const go = () => {
      if (lock.current || !mounted.current) return;
      dismiss();
      leave();
    };
    if (lock.current) Alert.alert(...STILL_SAVING);
    else if (!written) go();
    else Alert.alert('Your review is not saved', 'Opening the notification closes it and discards what you wrote.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard and open', style: 'destructive', onPress: go },
    ]);
  }, 'review'));

  const submit = async () => {
    if (lock.current || disabled || !current()) return;
    const allowed = booking
      ? reviewAction(booking) === (review ? 'edit' : 'create')
      : canEdit(review);
    if (booking?.changed) {
      setError('This visit changed. Close and refresh before writing another review.');
      setUncertain(true);
      return;
    }
    if (!allowed || (review && review.bookingId !== bookingId)) {
      close();
      refresh();
      Alert.alert('Review unavailable', 'Check the latest review status before continuing.');
      return;
    }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await reviewService.submitReview(
        { bookingId, rating, comment }, useAuthStore.getState().token, review?._id
      );
      if (!current()) return;
      saved(result.data);
      Alert.alert(review ? 'Review updated' : 'Review submitted', 'Thank you for your feedback.');
    } catch (err) {
      if (!current()) return;
      const code = err.response?.data?.error?.code;
      const status = err.response?.status;
      if (['INVALID_BOOKING', 'ALREADY_REVIEWED', 'REVIEW_WINDOW_CLOSED',
        'EDIT_WINDOW_CLOSED', 'REVIEW_NOT_FOUND'].includes(code)) {
        close();
        refresh();
        Alert.alert('Review', messageOf(err));
      } else if (status === 403 || status === 404) {
        close();
        refresh();
        Alert.alert('Review unavailable', 'This visit or its review is no longer available to you.');
      } else if (!status || status === 408 || status === 409 || status >= 500) {
        setUncertain(true);
        setError('We could not confirm the save. Close and check your reviews before trying again.');
      } else {
        setError(messageOf(err, 'Could not save the review.'));
      }
    } finally {
      lock.current = false;
      if (current()) setBusy(false);
    }
  };

  return (
    <Modal visible transparent animationType="slide" onRequestClose={dismiss}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.container}>
          <View style={styles.card}>
            <View style={styles.header}>
              <Text style={styles.title}>{review ? 'Edit review' : 'Rate your visit'}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Close review"
                disabled={busy} onPress={dismiss} hitSlop={10}>
                <Ionicons name="close" size={24} color={Colors.primary} />
              </Pressable>
            </View>
            <Text style={styles.hint}>{review ? 'You can edit for 24 hours after submitting.'
              : 'Choose a star rating. You can edit your review for 24 hours.'}</Text>
            <View style={styles.stars}>
              {[1, 2, 3, 4, 5].map(star => (
                <Pressable key={star} accessibilityLabel={star + ' out of 5'} accessibilityRole="radio"
                  accessibilityState={{ checked: rating === star }} style={styles.star}
                  disabled={busy || uncertain} onPress={() => setRating(star)}>
                  <Ionicons name={star <= rating ? 'star' : 'star-outline'} size={32} color={Colors.secondary} />
                </Pressable>
              ))}
            </View>
            <Text style={styles.label}>Comment (optional)</Text>
            <TextInput style={styles.input} placeholder="Share your experience..."
              placeholderTextColor={Colors.textMuted} multiline maxLength={500} value={comment}
              editable={!busy && !uncertain} onChangeText={setComment} textAlignVertical="top" />
            <Text style={styles.count}>{comment.length}/500</Text>
            {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
            <Pressable accessibilityRole="button" disabled={!uncertain && disabled}
              style={[styles.submit, !uncertain && disabled && styles.disabled]}
              onPress={uncertain ? dismiss : submit}>
              {busy ? <ActivityIndicator color={Colors.background} /> :
                <Text style={styles.buttonText}>
                  {uncertain ? 'Close and refresh' : review ? 'Save changes' : 'Submit review'}
                </Text>}
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  container: { flexGrow: 1, justifyContent: 'center', padding: 22 },
  card: { backgroundColor: Colors.surface, borderRadius: 18, padding: 20 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { color: Colors.primary, fontSize: 20, fontWeight: '700' },
  hint: { color: Colors.textSecondary, fontSize: 14, lineHeight: 20, marginTop: 12 },
  stars: { flexDirection: 'row', alignSelf: 'center', marginVertical: 16 },
  star: { padding: 6 },
  label: { fontSize: 13, fontWeight: '600', color: Colors.primary, marginBottom: 9 },
  input: { minHeight: 110, borderRadius: 10, padding: 12, color: Colors.primary,
    backgroundColor: Colors.background, borderWidth: 1, borderColor: Colors.border },
  count: { textAlign: 'right', color: Colors.textSecondary, marginTop: 5, fontSize: 12 },
  error: { color: Colors.error, fontSize: 14, lineHeight: 20, marginTop: 12 },
  submit: { borderRadius: 10, padding: 14, alignItems: 'center', marginTop: 18, backgroundColor: Colors.primary },
  disabled: { opacity: 0.5 },
  buttonText: { color: Colors.background, fontWeight: '700', fontSize: 14 },
});
