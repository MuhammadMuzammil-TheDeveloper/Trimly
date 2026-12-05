
import React, { useEffect, useState } from 'react';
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
import useOwnerStaff from './useOwnerStaff';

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
    isWorkingDay: dayOfWeek !== 'SUNDAY',
  }));

const BarberScheduleModal = ({ navigation }) => {
  const route = useRoute();
  const { barberProfileId, barberName } = route.params || {};

  const {
    getBarberSchedule,
    setBarberSchedule,
    actionLoading,
  } = useOwnerStaff();

  const [schedule, setSchedule] = useState(createEmptySchedule);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    loadSchedule();
  }, [barberProfileId]);

  const loadSchedule = async () => {
    if (!barberProfileId) {
      setLoadError('Barber information is missing.');
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setLoadError('');

      const response = await getBarberSchedule(barberProfileId);
      const existingSchedule = response?.data?.schedule || response?.data;

      if (Array.isArray(existingSchedule) && existingSchedule.length > 0) {
        const mappedSchedule = createEmptySchedule().map((defaultDay) => {
          const savedDay = existingSchedule.find(
            (item) => item.dayOfWeek === defaultDay.dayOfWeek
          );

          return savedDay
            ? {
                ...defaultDay,
                ...savedDay,
                breakStart: savedDay.breakStart || '',
                breakEnd: savedDay.breakEnd || '',
              }
            : defaultDay;
        });

        setSchedule(mappedSchedule);
      }
    } catch (error) {
      setLoadError(
        error.response?.data?.error?.message ||
          error.response?.data?.message ||
          'Could not load the barber schedule.'
      );
    } finally {
      setLoading(false);
    }
  };

  const updateDay = (dayOfWeek, field, value) => {
    setSchedule((current) =>
      current.map((day) =>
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

    try {
      const payload = {
        schedule: schedule.map((day) => ({
          dayOfWeek: day.dayOfWeek,
          startTime: day.startTime,
          endTime: day.endTime,
          breakStart: day.breakStart || null,
          breakEnd: day.breakEnd || null,
          isWorkingDay: day.isWorkingDay,
        })),
      };

      const response = await setBarberSchedule(barberProfileId, payload);

      if (!response?.success) {
        throw new Error(response?.message || 'Could not save schedule.');
      }

      Alert.alert(
        'Schedule updated',
        response.message || 'Barber schedule saved successfully.',
        [{ text: 'Done', onPress: () => navigation.goBack() }]
      );
    } catch (error) {
      Alert.alert(
        'Unable to save',
        error.response?.data?.error?.message ||
          error.response?.data?.message ||
          error.message ||
          'Something went wrong.'
      );
    }
  };

  const renderTimeInput = (day, field, placeholder) => (
    <View style={styles.timeField}>
      <Text style={styles.inputLabel}>{placeholder}</Text>
      <TextInput
        value={day[field] || ''}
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
            {barberName || 'Barber'} · Set weekly working hours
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

        {schedule.map((day) => (
          <View key={day.dayOfWeek} style={styles.dayCard}>
            <View style={styles.dayHeader}>
              <Text style={styles.dayName}>
                {day.dayOfWeek.charAt(0) +
                  day.dayOfWeek.slice(1).toLowerCase()}
              </Text>

              <Pressable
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
              </Pressable>
            </View>

            {day.isWorkingDay ? (
              <>
                <View style={styles.timeRow}>
                  {renderTimeInput(day, 'startTime', 'Start')}
                  {renderTimeInput(day, 'endTime', 'End')}
                </View>

                <View style={styles.breakHeader}>
                  <Text style={styles.breakTitle}>Break (optional)</Text>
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
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>

        <Pressable
          style={[
            styles.saveButton,
            actionLoading && styles.disabledButton,
          ]}
          onPress={handleSave}
          disabled={actionLoading || !!loadError}
        >
          {actionLoading ? (
            <ActivityIndicator color={Colors.white} />
          ) : (
            <Text style={styles.saveText}>Save Schedule</Text>
          )}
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
