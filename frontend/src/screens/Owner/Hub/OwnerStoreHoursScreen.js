import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  Pressable,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import Colors from '../../../constants/Colors';
import SalonSwitcher from '../../../components/Owner/SalonSwitcher';
import useOwnerSalonInfo from '../../../hooks/useOwnerSalonInfo';
import { useReviewSalon } from '../../../hooks/useReviewPage';

const DAYS = [
  ['MONDAY', 'Monday'],
  ['TUESDAY', 'Tuesday'],
  ['WEDNESDAY', 'Wednesday'],
  ['THURSDAY', 'Thursday'],
  ['FRIDAY', 'Friday'],
  ['SATURDAY', 'Saturday'],
  ['SUNDAY', 'Sunday'],
];

// What a day shows, from the hours the salon has saved.
const dayLabel = (entry) => {
  if (!entry) return { text: 'Not set', open: false };
  if (entry.isClosed) return { text: 'Closed', open: false };
  if (entry.openTime && entry.closeTime) return { text: `${entry.openTime} to ${entry.closeTime}`, open: true };
  return { text: 'Not set', open: false };
};

// Read only: the app has no way to change a salon's opening hours yet.
const OwnerStoreHoursScreen = ({ navigation }) => {
  const salon = useReviewSalon();
  const [switching, setSwitching] = useState(false);
  const { hours, notSet, loading, error, reload } = useOwnerSalonInfo(salon.branchId);
  const active = salon.salons.find((row) => row._id === salon.branchId);
  const several = salon.salons.length > 1;

  let body;
  if (!salon.branchId) {
    body = (
      <Text style={styles.stateText}>
        {salon.loading ? 'Loading your salons…' : several ? 'Choose a salon to see its hours.' : 'No approved salon is registered to this account.'}
      </Text>
    );
  } else if (loading) {
    body = <ActivityIndicator color={Colors.secondary} style={styles.loader} />;
  } else if (error) {
    body = (
      <View style={styles.state}>
        <Text style={styles.stateText}>{error}</Text>
        <Pressable style={styles.retry} onPress={reload} accessibilityRole="button">
          <Text style={styles.retryText}>Try again</Text>
        </Pressable>
      </View>
    );
  } else if (notSet || !hours) {
    body = (
      <Text style={styles.stateText}>
        {notSet ? 'Opening hours have not been set for this salon.' : 'This salon\'s opening hours cannot be shown.'}
      </Text>
    );
  } else {
    body = DAYS.map(([key, name]) => {
      const day = dayLabel(hours.find((entry) => entry?.dayOfWeek === key));
      return (
        <View key={key} style={styles.dayCard} accessible accessibilityLabel={`${name}: ${day.text}`}>
          <Text style={styles.dayName}>{name}</Text>
          <Text style={[styles.dayTime, !day.open && styles.dayTimeOff]}>{day.text}</Text>
        </View>
      );
    });
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Pressable
          style={styles.backButton}
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <Ionicons name="arrow-back" size={22} color={Colors.text} />
        </Pressable>

        <View style={styles.headerText}>
          <Text style={styles.headerTitle} accessibilityRole="header">Store hours</Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>{active?.name || 'Your salon'}</Text>
        </View>
        {several && (
          <Pressable style={styles.change} onPress={() => setSwitching(true)} accessibilityRole="button"
            accessibilityLabel="Change salon">
            <Text style={styles.changeText}>Change salon</Text>
          </Pressable>
        )}
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {body}

        <View style={styles.notice}>
          <Ionicons name="information-circle-outline" size={20} color={Colors.secondary} />
          <Text style={styles.noticeText}>
            These are the hours customers see. They cannot be changed from the app yet.
          </Text>
        </View>
      </ScrollView>

      <SalonSwitcher visible={switching} salons={salon.salons} activeId={salon.branchId} onSelect={salon.select}
        onClose={() => setSwitching(false)} />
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
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: Colors.text,
  },
  headerSubtitle: {
    fontSize: 13,
    color: Colors.textSecondary,
    marginTop: 3,
  },
  change: {
    minHeight: 44,
    justifyContent: 'center',
  },
  changeText: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.secondary,
  },
  content: {
    padding: 20,
    paddingBottom: 40,
  },
  loader: {
    marginVertical: 40,
  },
  state: {
    alignItems: 'center',
  },
  stateText: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    color: Colors.text,
    marginVertical: 24,
  },
  retry: {
    minHeight: 46,
    paddingHorizontal: 22,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
  },
  retryText: {
    color: Colors.accent,
    fontSize: 14,
    fontWeight: '700',
  },
  dayCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 56,
    backgroundColor: Colors.surface,
    borderRadius: 14,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 10,
  },
  dayName: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.text,
  },
  dayTime: {
    fontSize: 15,
    color: Colors.text,
  },
  dayTimeOff: {
    color: Colors.textSecondary,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surfaceSecondary,
    padding: 14,
    borderRadius: 12,
    gap: 10,
    marginTop: 12,
  },
  noticeText: {
    flex: 1,
    color: Colors.textSecondary,
    fontSize: 13,
    lineHeight: 19,
  },
});

export default OwnerStoreHoursScreen;
