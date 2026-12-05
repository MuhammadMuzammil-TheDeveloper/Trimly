
import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  ScrollView,
  Pressable,
  StyleSheet,
  Switch,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import Colors from '../../../constants/Colors';

const DAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

const OwnerStoreHoursScreen = ({ navigation }) => {
  const [hours, setHours] = useState(
    DAYS.map((day) => ({
      day,
      enabled: false,
      openingTime: '',
      closingTime: '',
    }))
  );

  const updateDay = (index, changes) => {
    setHours((current) =>
      current.map((item, i) =>
        i === index ? { ...item, ...changes } : item
      )
    );
  };

  const handleSave = () => {
    Alert.alert(
      'Not connected yet',
      'Store hours will be saved when the backend endpoint is available.'
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Pressable
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <Ionicons name="arrow-back" size={22} color={Colors.text} />
        </Pressable>

        <View>
          <Text style={styles.headerTitle}>Store Hours</Text>
          <Text style={styles.headerSubtitle}>
            Manage your weekly opening hours
          </Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.intro}>
          <View style={styles.introIcon}>
            <Ionicons
              name="time-outline"
              size={24}
              color={Colors.secondary}
            />
          </View>
          <View style={styles.introTextContainer}>
            <Text style={styles.introTitle}>Weekly Schedule</Text>
            <Text style={styles.introDescription}>
              Enable the days your salon operates and enter its opening
              and closing times.
            </Text>
          </View>
        </View>

        {hours.map((item, index) => (
          <View key={item.day} style={styles.dayCard}>
            <View style={styles.dayHeader}>
              <Text style={styles.dayName}>{item.day}</Text>

              <View style={styles.dayStatus}>
                <Text
                  style={[
                    styles.statusText,
                    {
                      color: item.enabled
                        ? Colors.success
                        : Colors.textMuted,
                    },
                  ]}
                >
                  {item.enabled ? 'Open' : 'Closed'}
                </Text>

                <Switch
                  value={item.enabled}
                  onValueChange={(value) =>
                    updateDay(index, { enabled: value })
                  }
                  trackColor={{
                    false: Colors.border,
                    true: Colors.secondary,
                  }}
                  thumbColor={Colors.white}
                />
              </View>
            </View>

            {item.enabled && (
              <View style={styles.timeRow}>
                <View style={styles.timeField}>
                  <Text style={styles.timeLabel}>Opening Time</Text>
                  <TextInput
                    value={item.openingTime}
                    onChangeText={(value) =>
                      updateDay(index, { openingTime: value })
                    }
                    placeholder="09:00"
                    placeholderTextColor={Colors.textMuted}
                    style={styles.timeInput}
                  />
                </View>

                <View style={styles.timeField}>
                  <Text style={styles.timeLabel}>Closing Time</Text>
                  <TextInput
                    value={item.closingTime}
                    onChangeText={(value) =>
                      updateDay(index, { closingTime: value })
                    }
                    placeholder="21:00"
                    placeholderTextColor={Colors.textMuted}
                    style={styles.timeInput}
                  />
                </View>
              </View>
            )}
          </View>
        ))}

        <View style={styles.notice}>
          <Ionicons
            name="information-circle-outline"
            size={20}
            color={Colors.secondary}
          />
          <Text style={styles.noticeText}>
            These changes are currently local to this screen. Saving
            will be enabled after backend integration.
          </Text>
        </View>

        <Pressable style={styles.saveButton} onPress={handleSave}>
          <Text style={styles.saveButtonText}>Save Store Hours</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    gap: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: Colors.text,
  },
  headerSubtitle: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 3,
  },
  content: {
    padding: 20,
    paddingBottom: 40,
  },
  intro: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginBottom: 22,
  },
  introIcon: {
    width: 48,
    height: 48,
    borderRadius: 15,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  introTextContainer: {
    flex: 1,
  },
  introTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 4,
  },
  introDescription: {
    fontSize: 12,
    color: Colors.textSecondary,
    lineHeight: 18,
  },
  dayCard: {
    backgroundColor: Colors.surface,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 12,
  },
  dayHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  dayName: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.text,
  },
  dayStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '600',
  },
  timeRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 18,
  },
  timeField: {
    flex: 1,
  },
  timeLabel: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginBottom: 7,
  },
  timeInput: {
    height: 46,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    color: Colors.text,
    fontSize: 14,
    backgroundColor: Colors.background,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surfaceSecondary,
    padding: 14,
    borderRadius: 12,
    gap: 10,
    marginTop: 10,
    marginBottom: 22,
  },
  noticeText: {
    flex: 1,
    color: Colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
  },
  saveButton: {
    height: 54,
    backgroundColor: Colors.primary,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButtonText: {
    color: Colors.white,
    fontSize: 15,
    fontWeight: '700',
  },
});

export default OwnerStoreHoursScreen;
