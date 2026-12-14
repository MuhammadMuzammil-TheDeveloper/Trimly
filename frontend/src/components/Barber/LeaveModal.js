
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import Colors from '../../constants/Colors';
import useBarberStore from '../../store/useBarberStore';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const DAYS_AHEAD = 30;

const pad = (value) => String(value).padStart(2, '0');

// Local YYYY-MM-DD (avoids UTC date shifts)
const toDateKey = (date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

const toMinutes = (time) => {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
};

const toTime = (minutes) =>
  `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

const formatTime = (time) => {
  if (!time) return '--:--';

  const [hour, minute] = time.split(':').map(Number);
  const period = hour >= 12 ? 'PM' : 'AM';

  return `${hour % 12 || 12}:${pad(minute)} ${period}`;
};

const formatLeaveDate = (date) => {
  if (!date) return 'Date unavailable';

  const parsed = new Date(date);

  if (Number.isNaN(parsed.getTime())) return 'Date unavailable';

  return parsed.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
};

const FULL_DAY_START = '00:00';
const FULL_DAY_END = '23:59';

// 30 minute steps, 00:00 - 23:30
const TIME_OPTIONS = Array.from({ length: 48 }, (_, index) =>
  toTime(index * 30)
);

const DEFAULT_START = '09:00';
const DEFAULT_END = '17:00';

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

const LeaveModal = ({ navigation }) => {
  const leaves = useBarberStore((state) => state.leaves);
  const leavesLoading = useBarberStore((state) => state.leavesLoading);
  const leaveSubmitting = useBarberStore((state) => state.leaveSubmitting);
  const leaveDeletingId = useBarberStore((state) => state.leaveDeletingId);

  const fetchLeaves = useBarberStore((state) => state.fetchLeaves);
  const addLeave = useBarberStore((state) => state.addLeave);
  const deleteLeave = useBarberStore((state) => state.deleteLeave);

  // Form state
  const [leaveDate, setLeaveDate] = useState('');
  const [fullDay, setFullDay] = useState(false);
  const [startTime, setStartTime] = useState(DEFAULT_START);
  const [endTime, setEndTime] = useState(DEFAULT_END);
  const [activeField, setActiveField] = useState(null);
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    fetchLeaves();
  }, [fetchLeaves]);

  // Next 30 days for the date picker
  const dateOptions = useMemo(() => {
    const today = new Date();

    return Array.from({ length: DAYS_AHEAD }, (_, index) => {
      const date = new Date(
        today.getFullYear(),
        today.getMonth(),
        today.getDate() + index
      );

      return {
        key: toDateKey(date),
        weekday: date.toLocaleDateString('en-GB', { weekday: 'short' }),
        day: date.getDate(),
        month: date.toLocaleDateString('en-GB', { month: 'short' }),
        isToday: index === 0,
      };
    });
  }, []);

  const sortedLeaves = useMemo(
    () =>
      [...leaves].sort(
        (a, b) => new Date(a.leaveDate || 0) - new Date(b.leaveDate || 0)
      ),
    [leaves]
  );

  const resetForm = () => {
    setLeaveDate('');
    setFullDay(false);
    setStartTime(DEFAULT_START);
    setEndTime(DEFAULT_END);
    setActiveField(null);
    setReason('');
    setFormError('');
  };

  const isOptionDisabled = (field, value) =>
    field === 'start'
      ? toMinutes(value) >= toMinutes(endTime)
      : toMinutes(value) <= toMinutes(startTime);

  const handlePickTime = (field, value) => {
    setFormError('');

    if (field === 'start') {
      setStartTime(value);
    } else {
      setEndTime(value);
    }

    setActiveField(null);
  };

  const handleFullDay = (value) => {
    setFullDay(value);
    setActiveField(null);
    setFormError('');

    if (value) {
      setStartTime(FULL_DAY_START);
      setEndTime(FULL_DAY_END);
    } else {
      setStartTime(DEFAULT_START);
      setEndTime(DEFAULT_END);
    }
  };

  const validateForm = () => {
    if (!leaveDate) {
      setFormError('Please choose the leave date.');
      return false;
    }

    if (toMinutes(startTime) >= toMinutes(endTime)) {
      setFormError('End time must be later than start time.');
      return false;
    }

    return true;
  };

  const handleAddLeave = async () => {
    if (!validateForm()) return;

    const result = await addLeave({
      leaveDate,
      startTime,
      endTime,
      reason: reason.trim(),
    });

    if (!result.success) {
      Alert.alert('Error', result.error);
      return;
    }

    Alert.alert('Success', 'Leave added successfully.');
    resetForm();
  };

  const handleDeleteLeave = (leaveId) => {
    Alert.alert('Remove Leave', 'Are you sure you want to remove this leave?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          const result = await deleteLeave(leaveId);

          if (!result.success) {
            Alert.alert('Error', result.error);
            return;
          }

          Alert.alert('Success', 'Leave removed successfully.');
        },
      },
    ]);
  };

  // ---- Render pieces ------------------------------------------------------

  const renderTimeField = (field, label, value) => {
    const isActive = activeField === field;

    return (
      <Pressable
        style={[
          styles.timeField,
          isActive && styles.timeFieldActive,
          fullDay && styles.timeFieldDisabled,
        ]}
        onPress={() => setActiveField(isActive ? null : field)}
        disabled={fullDay}
      >
        <Text style={styles.timeFieldLabel}>{label}</Text>
        <Text style={styles.timeFieldValue}>{formatTime(value)}</Text>
      </Pressable>
    );
  };

  const renderTimeOptions = () => {
    if (!activeField) return null;

    const current = activeField === 'start' ? startTime : endTime;

    return (
      <View style={styles.optionsBox}>
        <ScrollView
          style={styles.optionsScroll}
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.optionsGrid}>
            {TIME_OPTIONS.map((option) => {
              const disabled = isOptionDisabled(activeField, option);
              const selected = option === current;

              return (
                <Pressable
                  key={option}
                  disabled={disabled}
                  style={[
                    styles.optionChip,
                    selected && styles.optionChipSelected,
                    disabled && styles.optionChipDisabled,
                  ]}
                  onPress={() => handlePickTime(activeField, option)}
                >
                  <Text
                    style={[
                      styles.optionText,
                      selected && styles.optionTextSelected,
                    ]}
                  >
                    {formatTime(option)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
      </View>
    );
  };

  const renderLeave = (item) => {
    const isDeleting = leaveDeletingId === item._id;
    const isFullDay =
      item.startTime === FULL_DAY_START && item.endTime === FULL_DAY_END;

    return (
      <View key={item._id} style={styles.leaveCard}>
        <View style={styles.leaveIcon}>
          <Ionicons name="calendar" size={20} color={Colors.accent} />
        </View>

        <View style={styles.leaveDetails}>
          <Text style={styles.leaveDate}>{formatLeaveDate(item.leaveDate)}</Text>

          <Text style={styles.leaveTime}>
            {isFullDay
              ? 'Full day'
              : `${formatTime(item.startTime)} - ${formatTime(item.endTime)}`}
          </Text>

          {!!item.reason && (
            <Text style={styles.leaveReason} numberOfLines={2}>
              {item.reason}
            </Text>
          )}
        </View>

        <Pressable
          style={styles.deleteButton}
          onPress={() => handleDeleteLeave(item._id)}
          disabled={isDeleting}
        >
          {isDeleting ? (
            <ActivityIndicator color={Colors.error} size="small" />
          ) : (
            <Ionicons name="trash-outline" size={19} color={Colors.error} />
          )}
        </Pressable>
      </View>
    );
  };

  // ---- Screen -------------------------------------------------------------

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar barStyle="light-content" backgroundColor={Colors.primary} />

      {/* Header */}
      <View style={styles.header}>
        <Pressable style={styles.backButton} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={21} color={Colors.accent} />
        </Pressable>

        <View style={styles.headerText}>
          <Text style={styles.headerTitle}>Request Leave</Text>
          <Text style={styles.headerSubtitle}>Manage your time off</Text>
        </View>
      </View>

      <KeyboardAvoidingView
        style={styles.body}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}
        >
          {/* Form */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>New leave</Text>

            <Text style={styles.label}>Date</Text>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.dateRow}
            >
              {dateOptions.map((option) => {
                const selected = option.key === leaveDate;

                return (
                  <Pressable
                    key={option.key}
                    style={[styles.dateChip, selected && styles.dateChipSelected]}
                    onPress={() => {
                      setLeaveDate(option.key);
                      setFormError('');
                    }}
                  >
                    <Text
                      style={[
                        styles.dateWeekday,
                        selected && styles.dateTextSelected,
                      ]}
                    >
                      {option.isToday ? 'Today' : option.weekday}
                    </Text>

                    <Text
                      style={[styles.dateDay, selected && styles.dateDaySelected]}
                    >
                      {option.day}
                    </Text>

                    <Text
                      style={[
                        styles.dateMonth,
                        selected && styles.dateTextSelected,
                      ]}
                    >
                      {option.month}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <View style={styles.switchRow}>
              <View>
                <Text style={styles.switchTitle}>Full day</Text>
                <Text style={styles.switchHint}>Unavailable all day</Text>
              </View>

              <Switch
                value={fullDay}
                onValueChange={handleFullDay}
                trackColor={{ false: Colors.border, true: Colors.secondary }}
                thumbColor={Colors.white}
              />
            </View>

            <View style={styles.timePair}>
              {renderTimeField('start', 'From', startTime)}
              {renderTimeField('end', 'To', endTime)}
            </View>

            {renderTimeOptions()}

            <Text style={styles.label}>Reason (optional)</Text>

            <TextInput
              style={styles.reasonInput}
              placeholder="Add a short note..."
              placeholderTextColor={Colors.textMuted}
              value={reason}
              onChangeText={setReason}
              multiline
              textAlignVertical="top"
            />

            {formError ? <Text style={styles.formError}>{formError}</Text> : null}

            <Pressable
              style={[styles.addButton, leaveSubmitting && styles.disabledButton]}
              onPress={handleAddLeave}
              disabled={leaveSubmitting}
            >
              {leaveSubmitting ? (
                <ActivityIndicator color={Colors.primary} />
              ) : (
                <>
                  <Ionicons name="add" size={20} color={Colors.primary} />
                  <Text style={styles.addButtonText}>Add leave</Text>
                </>
              )}
            </Pressable>
          </View>

          {/* Leave list */}
          <View style={styles.listHeader}>
            <Text style={styles.listTitle}>My leaves</Text>

            <View style={styles.countPill}>
              <Text style={styles.countText}>{leaves.length}</Text>
            </View>
          </View>

          {leavesLoading && leaves.length === 0 ? (
            <ActivityIndicator
              size="large"
              color={Colors.secondary}
              style={styles.loader}
            />
          ) : sortedLeaves.length === 0 ? (
            <View style={styles.emptyContainer}>
              <Ionicons
                name="calendar-clear-outline"
                size={38}
                color={Colors.textMuted}
              />
              <Text style={styles.emptyTitle}>No leaves added</Text>
              <Text style={styles.emptySubtitle}>
                Your time off will appear here.
              </Text>
            </View>
          ) : (
            sortedLeaves.map(renderLeave)
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

export default LeaveModal;

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.primary,
  },

  body: {
    flex: 1,
    backgroundColor: Colors.background,
  },

  // Header
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 14,
    backgroundColor: Colors.primary,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderDark,
  },

  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.surfaceDark,
    alignItems: 'center',
    justifyContent: 'center',
  },

  headerText: {
    marginLeft: 14,
  },

  headerTitle: {
    color: Colors.textLight,
    fontSize: 19,
    fontWeight: '800',
  },

  headerSubtitle: {
    color: Colors.accent,
    fontSize: 12,
    marginTop: 2,
  },

  content: {
    padding: 16,
    paddingBottom: 40,
  },

  // Form card
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 16,
  },

  cardTitle: {
    color: Colors.text,
    fontSize: 17,
    fontWeight: '800',
  },

  label: {
    color: Colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginTop: 16,
    marginBottom: 8,
  },

  // Date chips
  dateRow: {
    gap: 8,
    paddingRight: 8,
  },

  dateChip: {
    width: 58,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.background,
    alignItems: 'center',
  },

  dateChipSelected: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },

  dateWeekday: {
    color: Colors.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },

  dateDay: {
    color: Colors.text,
    fontSize: 20,
    fontWeight: '800',
    marginVertical: 2,
  },

  dateDaySelected: {
    color: Colors.accent,
  },

  dateMonth: {
    color: Colors.textMuted,
    fontSize: 11,
  },

  dateTextSelected: {
    color: Colors.textLight,
  },

  // Full day switch
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 16,
    paddingVertical: 10,
    paddingHorizontal: 14,
    backgroundColor: Colors.background,
    borderRadius: 12,
  },

  switchTitle: {
    color: Colors.text,
    fontSize: 14,
    fontWeight: '700',
  },

  switchHint: {
    color: Colors.textMuted,
    fontSize: 11,
    marginTop: 2,
  },

  // Times
  timePair: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },

  timeField: {
    flex: 1,
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },

  timeFieldActive: {
    borderColor: Colors.secondary,
    borderWidth: 2,
  },

  timeFieldDisabled: {
    opacity: 0.5,
  },

  timeFieldLabel: {
    color: Colors.textMuted,
    fontSize: 11,
    fontWeight: '600',
  },

  timeFieldValue: {
    color: Colors.text,
    fontSize: 16,
    fontWeight: '700',
    marginTop: 2,
  },

  optionsBox: {
    backgroundColor: Colors.background,
    borderRadius: 14,
    padding: 10,
    marginTop: 10,
  },

  optionsScroll: {
    maxHeight: 150,
  },

  optionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },

  optionChip: {
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
  },

  optionChipSelected: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },

  optionChipDisabled: {
    opacity: 0.3,
  },

  optionText: {
    color: Colors.text,
    fontSize: 12,
    fontWeight: '600',
  },

  optionTextSelected: {
    color: Colors.accent,
  },

  // Reason
  reasonInput: {
    minHeight: 74,
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: Colors.text,
    fontSize: 14,
  },

  formError: {
    color: Colors.error,
    fontSize: 13,
    marginTop: 12,
  },

  addButton: {
    height: 50,
    backgroundColor: Colors.accent,
    borderRadius: 13,
    marginTop: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },

  addButtonText: {
    color: Colors.primary,
    fontSize: 15,
    fontWeight: '800',
  },

  disabledButton: {
    opacity: 0.6,
  },

  // List
  listHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 26,
    marginBottom: 12,
    gap: 8,
  },

  listTitle: {
    color: Colors.text,
    fontSize: 17,
    fontWeight: '800',
  },

  countPill: {
    minWidth: 24,
    height: 22,
    borderRadius: 11,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 7,
  },

  countText: {
    color: Colors.accent,
    fontSize: 11,
    fontWeight: '800',
  },

  leaveCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 12,
    marginBottom: 10,
  },

  leaveIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },

  leaveDetails: {
    flex: 1,
    marginLeft: 12,
  },

  leaveDate: {
    color: Colors.text,
    fontSize: 14,
    fontWeight: '700',
  },

  leaveTime: {
    color: Colors.secondary,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 3,
  },

  leaveReason: {
    color: Colors.textSecondary,
    fontSize: 12,
    marginTop: 3,
  },

  deleteButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#FBEDED',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },

  loader: {
    marginTop: 30,
  },

  emptyContainer: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 26,
    alignItems: 'center',
  },

  emptyTitle: {
    color: Colors.text,
    fontSize: 15,
    fontWeight: '700',
    marginTop: 10,
  },

  emptySubtitle: {
    color: Colors.textSecondary,
    fontSize: 12,
    marginTop: 4,
    textAlign: 'center',
  },
});
