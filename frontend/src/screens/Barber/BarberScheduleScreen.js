
import React, { useEffect, useMemo, useState } from 'react';

import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import Colors from '../../constants/Colors';
import useBarberStore from '../../store/useBarberStore';
import BarberHeader from '../../components/Barber/BarberHeader';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const WEEK_DAYS = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY',
];

const JS_DAY_NAMES = [
  'SUNDAY',
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
];

const DEFAULT_START = '10:00';
const DEFAULT_END = '18:00';

const formatDay = (day) =>
  day ? day.charAt(0) + day.slice(1).toLowerCase() : '';

const shortDay = (day) => formatDay(day).slice(0, 3);

const formatTime = (time) => {
  if (!time) return '--:--';

  const [hour, minute] = time.split(':').map(Number);
  const period = hour >= 12 ? 'PM' : 'AM';
  const formattedHour = hour % 12 || 12;

  return `${formattedHour}:${String(minute).padStart(2, '0')} ${period}`;
};

const getMinutes = (time) => {
  if (!time || !/^\d{1,2}:\d{2}$/.test(time)) return 0;

  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
};

const toTime = (minutes) => {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;

  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
};

const getDailyMinutes = (day) => {
  if (!day || !day.isWorkingDay) return 0;

  let total = getMinutes(day.endTime) - getMinutes(day.startTime);

  if (day.breakStart && day.breakEnd) {
    total -= getMinutes(day.breakEnd) - getMinutes(day.breakStart);
  }

  return Math.max(total, 0);
};

const formatHours = (minutes) => {
  const hours = minutes / 60;

  return Number.isInteger(hours) ? `${hours}h` : `${hours.toFixed(1)}h`;
};

const formatRequestDate = (date) => {
  if (!date) return 'Not available';

  const parsedDate = new Date(date);

  if (Number.isNaN(parsedDate.getTime())) return 'Not available';

  return parsedDate.toLocaleDateString('en-PK', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
};

const getRequestStatus = (request) => {
  const status =
    request.overallStatusId?.name ||
    request.overallStatus?.name ||
    request.status?.name ||
    request.status ||
    'PENDING';

  return String(status)
    .replaceAll('_', ' ')
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase());
};

const getStatusColor = (status) => {
  const value = status.toLowerCase();

  if (value.includes('reject') || value.includes('declin')) {
    return Colors.error;
  }

  if (value.includes('approv') || value.includes('active')) {
    return Colors.success;
  }

  return Colors.warning;
};

// Time options in 30 minute steps (05:00 - 23:30)
const TIME_OPTIONS = Array.from({ length: 38 }, (_, index) =>
  toTime(5 * 60 + index * 30)
);

// Default break: 14:00 - 15:00 when it fits, otherwise the middle of the day
const getDefaultBreak = (start, end) => {
  const s = getMinutes(start);
  const e = getMinutes(end);

  if (s <= 14 * 60 && 15 * 60 <= e) {
    return { breakStart: '14:00', breakEnd: '15:00' };
  }

  const middle = Math.round((s + e) / 2 / 30) * 30;
  const breakEnd = Math.min(middle + 30, e);

  return {
    breakStart: toTime(Math.max(breakEnd - 30, s)),
    breakEnd: toTime(breakEnd),
  };
};

const FIELD_LABELS = {
  startTime: 'Select start time',
  endTime: 'Select end time',
  breakStart: 'Select break start',
  breakEnd: 'Select break end',
};

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

const BarberScheduleScreen = ({ navigation }) => {
  const {
    schedule,
    scheduleLoading,
    scheduleError,
    fetchSchedule,

    scheduleRequestSubmitting,
    scheduleRequestError,
    submitScheduleRequest,
    clearScheduleError,
    clearScheduleRequestError,
    scheduleRequests,
    scheduleRequestsLoading,
    fetchScheduleRequests,
  } = useBarberStore();

  const [refreshing, setRefreshing] = useState(false);

  // Local changes are not active until owner approval
  const [pendingChanges, setPendingChanges] = useState([]);

  const [requestsOpen, setRequestsOpen] = useState(false);

  // Editor
  const [modalVisible, setModalVisible] = useState(false);
  const [selectedDay, setSelectedDay] = useState(null);
  const [applyToDays, setApplyToDays] = useState([]);
  const [activeField, setActiveField] = useState(null);
  const [formError, setFormError] = useState('');

  const [form, setForm] = useState({
    startTime: DEFAULT_START,
    endTime: DEFAULT_END,
    breakStart: '',
    breakEnd: '',
    isWorkingDay: true,
    hasBreak: false,
  });

  useEffect(() => {
    fetchSchedule();
    fetchScheduleRequests();
  }, []);

  const scheduleMap = useMemo(
    () =>
      schedule.reduce((result, item) => {
        result[item.dayOfWeek] = item;
        return result;
      }, {}),
    [schedule]
  );

  // Show unsubmitted edits in the list so the barber sees the result
  const displayMap = useMemo(() => {
    const merged = { ...scheduleMap };

    pendingChanges.forEach((item) => {
      merged[item.dayOfWeek] = item;
    });

    return merged;
  }, [scheduleMap, pendingChanges]);

  const summary = useMemo(() => {
    const days = WEEK_DAYS.map((name) => displayMap[name]).filter(Boolean);

    return {
      workingDays: days.filter((day) => day.isWorkingDay).length,
      totalMinutes: days.reduce(
        (total, day) => total + getDailyMinutes(day),
        0
      ),
    };
  }, [displayMap]);

  const todayName = JS_DAY_NAMES[new Date().getDay()];

  const onRefresh = async () => {
    setRefreshing(true);

    await Promise.all([fetchSchedule(), fetchScheduleRequests()]);

    setRefreshing(false);
  };

  // ---- Editor -------------------------------------------------------------

  const openEditor = (dayName) => {
    const existingDay = displayMap[dayName];

    const startTime = existingDay?.startTime || DEFAULT_START;
    const endTime = existingDay?.endTime || DEFAULT_END;
    const hasBreak = Boolean(
      existingDay?.breakStart && existingDay?.breakEnd
    );

    setSelectedDay(dayName);
    setApplyToDays([dayName]);
    setActiveField(null);
    setFormError('');

    setForm({
      startTime,
      endTime,
      breakStart: hasBreak ? existingDay.breakStart : '',
      breakEnd: hasBreak ? existingDay.breakEnd : '',
      isWorkingDay: existingDay?.isWorkingDay ?? true,
      hasBreak,
    });

    setModalVisible(true);
  };

  const closeEditor = () => {
    setModalVisible(false);
    setSelectedDay(null);
    setActiveField(null);
    setFormError('');
  };

  const updateForm = (changes) => {
    setFormError('');
    setForm((previous) => ({ ...previous, ...changes }));
  };

  const toggleBreak = (value) => {
    if (!value) {
      setActiveField(null);
      updateForm({ hasBreak: false, breakStart: '', breakEnd: '' });
      return;
    }

    updateForm({
      hasBreak: true,
      ...getDefaultBreak(form.startTime, form.endTime),
    });
  };

  const toggleApplyDay = (dayName) => {
    if (dayName === selectedDay) return;

    setApplyToDays((previous) =>
      previous.includes(dayName)
        ? previous.filter((day) => day !== dayName)
        : [...previous, dayName]
    );
  };

  // Disable options that would make the day invalid
  const isOptionDisabled = (field, value) => {
    const minutes = getMinutes(value);
    const start = getMinutes(form.startTime);
    const end = getMinutes(form.endTime);

    switch (field) {
      case 'startTime':
        return minutes >= end;
      case 'endTime':
        return minutes <= start;
      case 'breakStart':
        return (
          minutes < start ||
          minutes >= end ||
          (form.breakEnd && minutes >= getMinutes(form.breakEnd))
        );
      case 'breakEnd':
        return (
          minutes > end ||
          minutes <= start ||
          (form.breakStart && minutes <= getMinutes(form.breakStart))
        );
      default:
        return false;
    }
  };

  const validateForm = () => {
    if (!form.isWorkingDay) return '';

    if (getMinutes(form.endTime) <= getMinutes(form.startTime)) {
      return 'End time must be later than start time.';
    }

    if (form.hasBreak) {
      if (!form.breakStart || !form.breakEnd) {
        return 'Please choose both break start and break end.';
      }

      const start = getMinutes(form.startTime);
      const end = getMinutes(form.endTime);
      const breakStart = getMinutes(form.breakStart);
      const breakEnd = getMinutes(form.breakEnd);

      if (breakStart >= breakEnd || breakStart < start || breakEnd > end) {
        return 'Break must be within working hours.';
      }
    }

    return '';
  };

  const saveDayChanges = () => {
    const error = validateForm();

    if (error) {
      setFormError(error);
      return;
    }

    const buildDay = (dayOfWeek) => ({
      dayOfWeek,
      startTime: form.startTime,
      endTime: form.endTime,
      breakStart: form.isWorkingDay && form.hasBreak ? form.breakStart : null,
      breakEnd: form.isWorkingDay && form.hasBreak ? form.breakEnd : null,
      isWorkingDay: form.isWorkingDay,
    });

    setPendingChanges((previous) => {
      const filtered = previous.filter(
        (item) => !applyToDays.includes(item.dayOfWeek)
      );

      return [...filtered, ...applyToDays.map(buildDay)];
    });

    closeEditor();
  };

  // ---- Requests -----------------------------------------------------------

  const handleSubmitRequest = () => {
    if (!pendingChanges.length) return;

    Alert.alert(
      'Submit Schedule Request',
      'Your changes will be sent to the salon owner for approval.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Submit',
          onPress: async () => {
            const result = await submitScheduleRequest(pendingChanges);

            if (result.success) {
              setPendingChanges([]);

              Alert.alert(
                'Request Submitted',
                result.message ||
                  'Your schedule request has been sent to the salon owner.'
              );
            } else {
              Alert.alert(
                'Submission Failed',
                result.error || 'Unable to submit request.'
              );
            }
          },
        },
      ]
    );
  };

  const handleDiscard = () => {
    Alert.alert(
      'Discard Changes',
      'Remove all unsubmitted schedule edits?',
      [
        { text: 'Keep Editing', style: 'cancel' },
        {
          text: 'Discard',
          style: 'destructive',
          onPress: () => setPendingChanges([]),
        },
      ]
    );
  };

  const handleAddLeave = () => {
    navigation.navigate('LeaveModal');
  };

  // ---- Render pieces ------------------------------------------------------

  const renderDayRow = (dayName, index) => {
    const day = displayMap[dayName];
    const isToday = dayName === todayName;
    const isLast = index === WEEK_DAYS.length - 1;

    const hasPendingChange = pendingChanges.some(
      (item) => item.dayOfWeek === dayName
    );

    let timeText = 'Not configured';
    let breakText = '';

    if (day) {
      if (day.isWorkingDay) {
        timeText = `${formatTime(day.startTime)} - ${formatTime(day.endTime)}`;

        if (day.breakStart && day.breakEnd) {
          breakText = `Break ${formatTime(day.breakStart)} - ${formatTime(
            day.breakEnd
          )}`;
        }
      } else {
        timeText = 'Day off';
      }
    }

    const isOff = !day || !day.isWorkingDay;

    return (
      <Pressable
        key={dayName}
        style={[
          styles.dayRow,
          isToday && styles.dayRowToday,
          !isLast && styles.dayRowDivider,
        ]}
        onPress={() => openEditor(dayName)}
      >
        <View style={[styles.dayBadge, isToday && styles.dayBadgeToday]}>
          <Text
            style={[styles.dayBadgeText, isToday && styles.dayBadgeTextToday]}
          >
            {shortDay(dayName)}
          </Text>
        </View>

        <View style={styles.dayDetails}>
          <Text style={[styles.dayTime, isOff && styles.dayTimeOff]}>
            {timeText}
          </Text>

          {breakText ? (
            <View style={styles.breakRow}>
              <Ionicons
                name="cafe-outline"
                size={12}
                color={Colors.textMuted}
              />
              <Text style={styles.breakText}>{breakText}</Text>
            </View>
          ) : null}
        </View>

        {hasPendingChange && <View style={styles.pendingDot} />}

        <Ionicons
          name="chevron-forward"
          size={18}
          color={Colors.textMuted}
        />
      </Pressable>
    );
  };

  const renderRequests = () => {
    const latestStatus = scheduleRequests.length
      ? getRequestStatus(scheduleRequests[0])
      : null;

    return (
      <View style={styles.panel}>
        <Pressable
          style={styles.linkRow}
          onPress={() => setRequestsOpen((open) => !open)}
        >
          <View style={styles.linkIcon}>
            <Ionicons
              name="document-text-outline"
              size={19}
              color={Colors.secondary}
            />
          </View>

          <View style={styles.linkTexts}>
            <Text style={styles.linkTitle}>Schedule Requests</Text>
            <Text style={styles.linkSubtitle}>
              {scheduleRequests.length
                ? `${scheduleRequests.length} submitted`
                : 'No requests yet'}
            </Text>
          </View>

          {latestStatus && (
            <View
              style={[
                styles.statusPill,
                { borderColor: getStatusColor(latestStatus) },
              ]}
            >
              <Text
                style={[
                  styles.statusPillText,
                  { color: getStatusColor(latestStatus) },
                ]}
              >
                {latestStatus}
              </Text>
            </View>
          )}

          <Ionicons
            name={requestsOpen ? 'chevron-up' : 'chevron-down'}
            size={18}
            color={Colors.textMuted}
          />
        </Pressable>

        {requestsOpen && (
          <View style={styles.requestList}>
            {scheduleRequestsLoading ? (
              <ActivityIndicator size="small" color={Colors.secondary} />
            ) : scheduleRequests.length === 0 ? (
              <Text style={styles.emptyText}>
                Your submitted schedule requests will appear here.
              </Text>
            ) : (
              scheduleRequests.map((request) => {
                const status = getRequestStatus(request);
                const changes = Array.isArray(request.requestedChanges)
                  ? request.requestedChanges
                  : [];

                return (
                  <View key={request._id} style={styles.requestItem}>
                    <View style={styles.requestTop}>
                      <Text style={styles.requestDate}>
                        {formatRequestDate(request.createdAt)}
                      </Text>

                      <View
                        style={[
                          styles.statusPill,
                          { borderColor: getStatusColor(status) },
                        ]}
                      >
                        <Text
                          style={[
                            styles.statusPillText,
                            { color: getStatusColor(status) },
                          ]}
                        >
                          {status}
                        </Text>
                      </View>
                    </View>

                    <Text style={styles.requestDays}>
                      {changes.length
                        ? changes
                            .map((change) => shortDay(change.dayOfWeek))
                            .join(', ')
                        : 'No change details available'}
                    </Text>

                    <Text style={styles.requestEffective}>
                      Effective {formatRequestDate(request.effectiveDate)}
                    </Text>
                  </View>
                );
              })
            )}
          </View>
        )}
      </View>
    );
  };

  const renderTimeField = (field, label, value) => {
    const isActive = activeField === field;

    return (
      <Pressable
        style={[styles.timeField, isActive && styles.timeFieldActive]}
        onPress={() => setActiveField(isActive ? null : field)}
      >
        <Text style={styles.timeFieldLabel}>{label}</Text>
        <Text style={styles.timeFieldValue}>
          {value ? formatTime(value) : 'Select'}
        </Text>
      </Pressable>
    );
  };

  const renderTimeOptions = () => {
    if (!activeField) return null;

    const currentValue = form[activeField];
    const options =
      currentValue && !TIME_OPTIONS.includes(currentValue)
        ? [currentValue, ...TIME_OPTIONS]
        : TIME_OPTIONS;

    return (
      <View style={styles.optionsBox}>
        <Text style={styles.optionsTitle}>{FIELD_LABELS[activeField]}</Text>

        <ScrollView
          style={styles.optionsScroll}
          nestedScrollEnabled
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.optionsGrid}>
            {options.map((option) => {
              const disabled = isOptionDisabled(activeField, option);
              const selected = option === currentValue;

              return (
                <Pressable
                  key={option}
                  disabled={disabled}
                  style={[
                    styles.optionChip,
                    selected && styles.optionChipSelected,
                    disabled && styles.optionChipDisabled,
                  ]}
                  onPress={() => {
                    updateForm({ [activeField]: option });
                    setActiveField(null);
                  }}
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

  // ---- Screen -------------------------------------------------------------

  if (scheduleLoading && schedule.length === 0) {
    return (
      <SafeAreaView style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={Colors.secondary} />
        <Text style={styles.loadingText}>Loading your schedule...</Text>
      </SafeAreaView>
    );
  }

  const hasPending = pendingChanges.length > 0;

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <BarberHeader navigation={navigation} />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          hasPending && styles.scrollContentWithBar,
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={Colors.secondary}
          />
        }
      >
        {/* Title + summary */}
        <View style={styles.hero}>
          <Text style={styles.heroTitle}>My Schedule</Text>

          <View style={styles.heroStats}>
            <View style={styles.heroStat}>
              <Text style={styles.heroValue}>{summary.workingDays}</Text>
              <Text style={styles.heroLabel}>Working days</Text>
            </View>

            <View style={styles.heroDivider} />

            <View style={styles.heroStat}>
              <Text style={styles.heroValue}>
                {formatHours(summary.totalMinutes)}
              </Text>
              <Text style={styles.heroLabel}>Hours / week</Text>
            </View>
          </View>

          <View style={styles.heroToday}>
            <Ionicons name="today-outline" size={15} color={Colors.accent} />
            <Text style={styles.heroTodayText}>
              Today ·{' '}
              {displayMap[todayName]?.isWorkingDay
                ? `${formatTime(displayMap[todayName].startTime)} - ${formatTime(
                    displayMap[todayName].endTime
                  )}`
                : 'Day off'}
            </Text>
          </View>
        </View>

        {scheduleError && (
          <View style={styles.errorContainer}>
            <Text style={styles.errorText}>{scheduleError}</Text>

            <Pressable
              onPress={() => {
                clearScheduleError();
                fetchSchedule();
              }}
            >
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          </View>
        )}

        {/* Week list */}
        <View style={styles.panel}>{WEEK_DAYS.map(renderDayRow)}</View>

        <Text style={styles.hint}>
          Tap a day to edit. Changes need salon owner approval before they
          become active.
        </Text>

        {/* Requests + leave */}
        {renderRequests()}

        <View style={styles.panel}>
          <Pressable style={styles.linkRow} onPress={handleAddLeave}>
            <View style={styles.linkIcon}>
              <Ionicons
                name="calendar-clear-outline"
                size={19}
                color={Colors.secondary}
              />
            </View>

            <View style={styles.linkTexts}>
              <Text style={styles.linkTitle}>Request Leave</Text>
              <Text style={styles.linkSubtitle}>
                Add your upcoming leave dates
              </Text>
            </View>

            <Ionicons
              name="chevron-forward"
              size={18}
              color={Colors.textMuted}
            />
          </Pressable>
        </View>
      </ScrollView>

      {/* Sticky submit bar */}
      {hasPending && (
        <View style={styles.submitBar}>
          {scheduleRequestError ? (
            <Pressable onPress={clearScheduleRequestError}>
              <Text style={styles.barError}>{scheduleRequestError}</Text>
            </Pressable>
          ) : null}

          <View style={styles.submitRow}>
            <View style={styles.submitInfo}>
              <Text style={styles.submitTitle}>
                {pendingChanges.length}{' '}
                {pendingChanges.length === 1 ? 'day' : 'days'} edited
              </Text>

              <Pressable onPress={handleDiscard}>
                <Text style={styles.discardText}>Discard</Text>
              </Pressable>
            </View>

            <Pressable
              style={[
                styles.submitButton,
                scheduleRequestSubmitting && styles.disabledButton,
              ]}
              onPress={handleSubmitRequest}
              disabled={scheduleRequestSubmitting}
            >
              {scheduleRequestSubmitting ? (
                <ActivityIndicator color={Colors.primary} />
              ) : (
                <Text style={styles.submitButtonText}>
                  Submit for approval
                </Text>
              )}
            </Pressable>
          </View>
        </View>
      )}

      {/* Edit day sheet */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={closeEditor}
      >
        <View style={styles.modalOverlay}>
          <Pressable style={styles.modalBackdrop} onPress={closeEditor} />

          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {selectedDay ? formatDay(selectedDay) : ''}
              </Text>

              <Pressable style={styles.closeButton} onPress={closeEditor}>
                <Ionicons name="close" size={22} color={Colors.text} />
              </Pressable>
            </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {/* Working day */}
              <View style={styles.switchRow}>
                <Text style={styles.fieldTitle}>Working day</Text>

                <Switch
                  value={form.isWorkingDay}
                  onValueChange={(value) => {
                    setActiveField(null);
                    updateForm({ isWorkingDay: value });
                  }}
                  trackColor={{
                    false: Colors.border,
                    true: Colors.secondary,
                  }}
                  thumbColor={Colors.white}
                />
              </View>

              {form.isWorkingDay && (
                <>
                  <Text style={styles.sectionLabel}>Working hours</Text>

                  <View style={styles.fieldPair}>
                    {renderTimeField('startTime', 'Start', form.startTime)}
                    {renderTimeField('endTime', 'End', form.endTime)}
                  </View>

                  <View style={styles.switchRow}>
                    <Text style={styles.fieldTitle}>Break</Text>

                    <Switch
                      value={form.hasBreak}
                      onValueChange={toggleBreak}
                      trackColor={{
                        false: Colors.border,
                        true: Colors.secondary,
                      }}
                      thumbColor={Colors.white}
                    />
                  </View>

                  {form.hasBreak && (
                    <View style={styles.fieldPair}>
                      {renderTimeField('breakStart', 'From', form.breakStart)}
                      {renderTimeField('breakEnd', 'To', form.breakEnd)}
                    </View>
                  )}

                  {renderTimeOptions()}
                </>
              )}

              {/* Apply to other days */}
              <Text style={styles.sectionLabel}>Apply to</Text>

              <View style={styles.applyRow}>
                {WEEK_DAYS.map((dayName) => {
                  const selected = applyToDays.includes(dayName);
                  const locked = dayName === selectedDay;

                  return (
                    <Pressable
                      key={dayName}
                      style={[
                        styles.applyChip,
                        selected && styles.applyChipSelected,
                      ]}
                      onPress={() => toggleApplyDay(dayName)}
                    >
                      <Text
                        style={[
                          styles.applyChipText,
                          selected && styles.applyChipTextSelected,
                          locked && styles.applyChipTextLocked,
                        ]}
                      >
                        {shortDay(dayName)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {formError ? (
                <Text style={styles.formError}>{formError}</Text>
              ) : null}

              <Pressable style={styles.saveButton} onPress={saveDayChanges}>
                <Text style={styles.saveButtonText}>Save changes</Text>
              </Pressable>

              <Text style={styles.modalNote}>
                Saving only prepares your changes. Submit them for owner
                approval from the bar at the bottom.
              </Text>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

export default BarberScheduleScreen;

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },

  loadingContainer: {
    flex: 1,
    backgroundColor: Colors.background,
    justifyContent: 'center',
    alignItems: 'center',
  },

  loadingText: {
    marginTop: 12,
    color: Colors.textSecondary,
    fontSize: 14,
  },

  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 30,
  },

  scrollContentWithBar: {
    paddingBottom: 130,
  },

  // Hero
  hero: {
    backgroundColor: Colors.primary,
    borderRadius: 20,
    padding: 18,
    marginBottom: 14,
  },

  heroTitle: {
    color: Colors.textLight,
    fontSize: 20,
    fontWeight: '800',
  },

  heroStats: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 16,
  },

  heroStat: {
    flex: 1,
  },

  heroValue: {
    color: Colors.accent,
    fontSize: 28,
    fontWeight: '800',
  },

  heroLabel: {
    color: Colors.textMuted,
    fontSize: 12,
    marginTop: 2,
  },

  heroDivider: {
    width: 1,
    height: 40,
    backgroundColor: Colors.borderDark,
    marginHorizontal: 16,
  },

  heroToday: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: Colors.surfaceDark,
    borderRadius: 11,
    paddingVertical: 9,
    paddingHorizontal: 12,
    marginTop: 16,
  },

  heroTodayText: {
    color: Colors.textLight,
    fontSize: 13,
    fontWeight: '600',
  },

  // Panels
  panel: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 12,
    overflow: 'hidden',
  },

  hint: {
    color: Colors.textMuted,
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 14,
    paddingHorizontal: 4,
  },

  // Day rows
  dayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
  },

  dayRowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },

  dayRowToday: {
    backgroundColor: 'rgba(229, 184, 117, 0.16)',
  },

  dayBadge: {
    width: 44,
    height: 36,
    borderRadius: 10,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },

  dayBadgeToday: {
    backgroundColor: Colors.primary,
  },

  dayBadgeText: {
    color: Colors.text,
    fontSize: 13,
    fontWeight: '700',
  },

  dayBadgeTextToday: {
    color: Colors.accent,
  },

  dayDetails: {
    flex: 1,
  },

  dayTime: {
    color: Colors.text,
    fontSize: 14,
    fontWeight: '600',
  },

  dayTimeOff: {
    color: Colors.textMuted,
    fontWeight: '500',
  },

  breakRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 3,
  },

  breakText: {
    color: Colors.textMuted,
    fontSize: 11,
  },

  pendingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.warning,
    marginRight: 8,
  },

  // Link rows (requests / leave)
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
  },

  linkIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },

  linkTexts: {
    flex: 1,
  },

  linkTitle: {
    color: Colors.text,
    fontSize: 14,
    fontWeight: '700',
  },

  linkSubtitle: {
    color: Colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },

  statusPill: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginRight: 8,
  },

  statusPillText: {
    fontSize: 10,
    fontWeight: '700',
  },

  // Requests
  requestList: {
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },

  requestItem: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },

  requestTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  requestDate: {
    color: Colors.text,
    fontSize: 13,
    fontWeight: '600',
  },

  requestDays: {
    color: Colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },

  requestEffective: {
    color: Colors.textMuted,
    fontSize: 11,
    marginTop: 3,
  },

  emptyText: {
    color: Colors.textMuted,
    fontSize: 12,
    textAlign: 'center',
    paddingVertical: 14,
  },

  // Errors
  errorContainer: {
    backgroundColor: Colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.error,
    padding: 12,
    marginBottom: 12,
  },

  errorText: {
    color: Colors.error,
    fontSize: 13,
  },

  retryText: {
    color: Colors.secondary,
    fontWeight: '700',
    marginTop: 6,
  },

  // Sticky submit bar
  submitBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Colors.primary,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 14,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
  },

  barError: {
    color: Colors.error,
    fontSize: 12,
    marginBottom: 8,
  },

  submitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  submitInfo: {
    flex: 1,
  },

  submitTitle: {
    color: Colors.textLight,
    fontSize: 14,
    fontWeight: '700',
  },

  discardText: {
    color: Colors.textMuted,
    fontSize: 12,
    marginTop: 3,
    textDecorationLine: 'underline',
  },

  submitButton: {
    minWidth: 150,
    height: 44,
    borderRadius: 12,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
  },

  submitButtonText: {
    color: Colors.primary,
    fontSize: 13,
    fontWeight: '800',
  },

  disabledButton: {
    opacity: 0.6,
  },

  // Edit sheet
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },

  modalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },

  modalContent: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 24,
    maxHeight: '90%',
  },

  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
  },

  modalTitle: {
    color: Colors.text,
    fontSize: 20,
    fontWeight: '800',
  },

  closeButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },

  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },

  fieldTitle: {
    color: Colors.text,
    fontSize: 15,
    fontWeight: '700',
  },

  sectionLabel: {
    color: Colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginTop: 12,
    marginBottom: 8,
  },

  fieldPair: {
    flexDirection: 'row',
    gap: 10,
  },

  timeField: {
    flex: 1,
    backgroundColor: Colors.surface,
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

  // Time options
  optionsBox: {
    backgroundColor: Colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 12,
    marginTop: 12,
  },

  optionsTitle: {
    color: Colors.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 8,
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
    backgroundColor: Colors.background,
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

  // Apply to
  applyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },

  applyChip: {
    width: 42,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },

  applyChipSelected: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },

  applyChipText: {
    color: Colors.text,
    fontSize: 12,
    fontWeight: '700',
  },

  applyChipTextSelected: {
    color: Colors.accent,
  },

  applyChipTextLocked: {
    opacity: 0.9,
  },

  formError: {
    color: Colors.error,
    fontSize: 13,
    marginTop: 12,
  },

  saveButton: {
    height: 48,
    borderRadius: 12,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 16,
  },

  saveButtonText: {
    color: Colors.accent,
    fontSize: 15,
    fontWeight: '800',
  },

  modalNote: {
    color: Colors.textMuted,
    fontSize: 11,
    textAlign: 'center',
    marginTop: 10,
  },
});
