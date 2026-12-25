
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRoute } from '@react-navigation/native';

import Colors from '../../../constants/Colors';
import useSalonForm from '../../../hooks/useSalonForm';
import { useStaffScope, useStaffRead, useStaffWrite } from './useOwnerStaff';
import staff, { scheduleEditing, staffDate } from '../../../services/ownerStaffService';

const DAYS = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY',
];

const createEmptySchedule = () =>
  DAYS.map((dayOfWeek) => ({
    dayOfWeek,
    startTime: '09:00',
    endTime: '18:00',
    breakStart: '',
    breakEnd: '',
    isWorkingDay: false,
  }));

const BarberScheduleModal = ({ navigation }) => {
  const route = useRoute();
  const { barberProfileId, barberName } = route.params || {};

  const scope = useStaffScope(route.params?.scope || {});
  const load = useCallback(() => staff.getBarberSchedule(scope, barberProfileId), [scope, barberProfileId]);
  const { data, loading, error: loadError, reload: loadSchedule } = useStaffRead(scope, load);
  const [draft, setSchedule] = useState(null);
  const action = useStaffWrite(scope);
  const actionLoading = action.busy;
  useSalonForm({ open: !!draft, dirty: true, busy: action.busy, close: () => navigation.goBack() });
  const schedule = draft || (scheduleEditing ? createEmptySchedule().map(day => ({
    ...day, ...data?.find(row => row.dayOfWeek === day.dayOfWeek),
  })) : (data || []));

  const updateDay = (dayOfWeek, field, value) => {
    setSchedule(
      schedule.map((day) =>
        day.dayOfWeek === dayOfWeek
          ? { ...day, [field]: value }
          : day
      )
    );
  };

  const validateSchedule = () => {
    for (const day of schedule) {
      if (!day.isWorkingDay) continue;

      const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

      if (
        !timePattern.test(day.startTime) ||
        !timePattern.test(day.endTime)
      ) {
        return `${day.dayOfWeek}: Enter valid start and end times (HH:mm).`;
      }

      if (day.startTime >= day.endTime) {
        return `${day.dayOfWeek}: End time must be after start time.`;
      }

      if (day.breakStart || day.breakEnd) {
        if (!day.breakStart || !day.breakEnd) {
          return `${day.dayOfWeek}: Enter both break times or leave both empty.`;
        }

        if (
          !timePattern.test(day.breakStart) ||
          !timePattern.test(day.breakEnd)
        ) {
          return `${day.dayOfWeek}: Enter valid break times (HH:mm).`;
        }

        if (
          day.breakStart >= day.breakEnd ||
          day.breakStart < day.startTime ||
          day.breakEnd > day.endTime
        ) {
          return `${day.dayOfWeek}: Break must fall within working hours.`;
        }
      }
    }

    return null;
  };

  const handleSave = async () => {
    const validationError = validateSchedule();

    if (validationError) {
      Alert.alert('Invalid schedule', validationError);
      return;
    }

    if (!scheduleEditing || !data || action.uncertain) return;
    const rows = schedule.map(({ dayOfWeek, startTime, endTime, breakStart, breakEnd, isWorkingDay }) =>
      ({ dayOfWeek, startTime, endTime, breakStart: breakStart || null, breakEnd: breakEnd || null, isWorkingDay }));
    action.prepare(() => staff.saveSchedule(scope, barberProfileId, rows, data.length > 0), result => {
      navigation.goBack();
      // A change to a saved schedule starts later; only a first schedule is in use at once.
      if (Array.isArray(result)) Alert.alert('Schedule saved', 'The schedule is now in use.');
      else Alert.alert('Schedule change saved', 'The new schedule starts on ' + staffDate(result.effectiveDate) +
        '. Until then the current schedule stays in use.');
    })();
  };

  const renderTimeInput = (day, field, placeholder) => (
    <View style={styles.timeField}>
      <Text style={styles.inputLabel}>{placeholder}</Text>
      <TextInput
        editable={scheduleEditing && !action.busy}
        value={day[field] || (scheduleEditing ? '' : '—')}
        onChangeText={(value) => updateDay(day.dayOfWeek, field, value)}
        placeholder="HH:mm"
        placeholderTextColor={Colors.textMuted}
        keyboardType="numbers-and-punctuation"
        maxLength={5}
        style={styles.timeInput}
      />
    </View>
  );

  if (loading) {
    return (
      <View style={styles.centerState}>
        <ActivityIndicator size="large" color={Colors.secondary} />
        <Text style={styles.loadingText}>Loading schedule...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.header}>
          <Text style={styles.heading}>Working Schedule</Text>
          <Text style={styles.subheading}>
            {scope && barberName || 'Barber'} · {scheduleEditing ? 'Set weekly hours' : 'View only'}
          </Text>
        </View>

        {!!loadError && (
          <View style={styles.errorBanner}>
            <Ionicons
              name="alert-circle-outline"
              size={19}
              color={Colors.error}
            />
            <Text style={styles.errorText}>{loadError}</Text>
            <Pressable onPress={loadSchedule}>
              <Text style={styles.retryText}>Retry</Text>
            </Pressable>
          </View>
        )}

        {scheduleEditing && !!data?.length && (
          <Text style={styles.subheading}>A change to a saved schedule starts later. The start date is shown when you save.</Text>
        )}
        {!!action.error && <Text style={styles.errorText}>{action.error}</Text>}
        {!loadError && !schedule.length && <Text style={styles.subheading}>No schedule saved.</Text>}
        {schedule.map((day) => (
          <View key={day.dayOfWeek} style={styles.dayCard}>
            <View style={styles.dayHeader}>
              <Text style={styles.dayName}>
                {day.dayOfWeek.charAt(0) +
                  day.dayOfWeek.slice(1).toLowerCase()}
              </Text>

              {scheduleEditing && <Pressable
                style={[
                  styles.toggle,
                  day.isWorkingDay && styles.toggleActive,
                ]}
                onPress={() =>
                  updateDay(
                    day.dayOfWeek,
                    'isWorkingDay',
                    !day.isWorkingDay
                  )
                }
              >
                <View
                  style={[
                    styles.toggleThumb,
                    day.isWorkingDay && styles.toggleThumbActive,
                  ]}
                />
              </Pressable>}
            </View>

            {day.isWorkingDay ? (
              <>
                <View style={styles.timeRow}>
                  {renderTimeInput(day, 'startTime', 'Start')}
                  {renderTimeInput(day, 'endTime', 'End')}
                </View>

                <View style={styles.breakHeader}>
                  <Text style={styles.breakTitle}>{scheduleEditing ? 'Break (optional)' : 'Break'}</Text>
                </View>

                <View style={styles.timeRow}>
                  {renderTimeInput(day, 'breakStart', 'Break start')}
                  {renderTimeInput(day, 'breakEnd', 'Break end')}
                </View>
              </>
            ) : (
              <Text style={styles.dayOffText}>Day off</Text>
            )}
          </View>
        ))}
      </ScrollView>

      <View style={styles.footer}>
        <Pressable
          style={styles.cancelButton}
          onPress={() => navigation.goBack()}
        >
          <Text style={styles.cancelText}>{scheduleEditing ? 'Cancel' : 'Close'}</Text>
        </Pressable>

        {scheduleEditing && <Pressable
          style={[
            styles.saveButton,
            actionLoading && styles.disabledButton,
          ]}
          onPress={handleSave}
          disabled={actionLoading || !!loadError || action.uncertain}
        >
          {actionLoading ? (
            <ActivityIndicator color={Colors.white} />
          ) : (
            <Text style={styles.saveText}>Save Schedule</Text>
          )}
        </Pressable>}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    padding: 20,
    paddingBottom: 25,
  },
  header: {
    marginBottom: 22,
  },
  heading: {
    fontSize: 24,
    fontWeight: '700',
    color: Colors.text,
  },
  subheading: {
    fontSize: 13,
    color: Colors.textSecondary,
    marginTop: 5,
  },
  dayCard: {
    backgroundColor: Colors.surface,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 15,
    marginBottom: 12,
  },
  dayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 13,
  },
  dayName: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.text,
  },
  toggle: {
    width: 43,
    height: 24,
    borderRadius: 12,
    backgroundColor: Colors.border,
    padding: 3,
    justifyContent: 'center',
  },
  toggleActive: {
    backgroundColor: Colors.secondary,
    alignItems: 'flex-end',
  },
  toggleThumb: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: Colors.white,
  },
  toggleThumbActive: {
    backgroundColor: Colors.white,
  },
  timeRow: {
    flexDirection: 'row',
    gap: 12,
  },
  timeField: {
    flex: 1,
  },
  inputLabel: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginBottom: 6,
  },
  timeInput: {
    height: 43,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 9,
    paddingHorizontal: 11,
    fontSize: 13,
    color: Colors.text,
    backgroundColor: Colors.background,
  },
  breakHeader: {
    marginTop: 14,
    marginBottom: 9,
  },
  breakTitle: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  dayOffText: {
    color: Colors.textMuted,
    fontSize: 12,
  },
  footer: {
    flexDirection: 'row',
    gap: 12,
    padding: 16,
    backgroundColor: Colors.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  cancelButton: {
    flex: 1,
    height: 49,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    color: Colors.text,
    fontWeight: '600',
  },
  saveButton: {
    flex: 1.5,
    height: 49,
    backgroundColor: Colors.primary,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveText: {
    color: Colors.white,
    fontWeight: '700',
  },
  disabledButton: {
    opacity: 0.6,
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.background,
  },
  loadingText: {
    color: Colors.textSecondary,
    marginTop: 12,
    fontSize: 13,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.error,
    borderRadius: 10,
    padding: 12,
    marginBottom: 14,
  },
  errorText: {
    flex: 1,
    color: Colors.error,
    fontSize: 12,
  },
  retryText: {
    color: Colors.secondary,
    fontWeight: '700',
    fontSize: 12,
  },
});

export default BarberScheduleModal;
