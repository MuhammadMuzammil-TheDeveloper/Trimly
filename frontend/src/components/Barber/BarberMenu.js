import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Colors from '../../constants/Colors';
import { t } from '../../utils/barberText';

// Everything that is not today's schedule lives here, so the dashboard stays simple.
const ITEMS = [
  { icon: 'calendar-outline', label: 'All appointments', hint: 'Upcoming and completed', go: 'Appointments' },
  { icon: 'time-outline', label: 'Weekly hours', hint: 'Your working days and times', go: 'Schedule' },
  { icon: 'stats-chart-outline', label: 'Statistics', hint: 'Earnings and weekly activity', go: 'BarberStatistics' },
  { icon: 'star-outline', label: 'Reviews', hint: 'What customers say', go: 'Reviews' },
  { icon: 'chatbubble-outline', label: 'Inbox', hint: 'Chats with customers', go: 'Inbox' },
  { icon: 'notifications-outline', label: 'Notifications', hint: 'Requests and updates', go: 'Notifications' },
];

export default function BarberMenu({ visible, onClose, navigation }) {
  const open = (route) => {
    onClose();
    navigation.navigate(route);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close menu">
        <Pressable style={styles.sheet} onPress={() => {}}>
          <View style={styles.handle} />
          <Text style={styles.title}>{t('Menu')}</Text>
          {ITEMS.map((item) => (
            <Pressable
              key={item.go}
              accessibilityRole="button"
              accessibilityLabel={`${item.label}. ${item.hint}`}
              onPress={() => open(item.go)}
              style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            >
              <View style={styles.iconBox}>
                <Ionicons name={item.icon} size={20} color={Colors.secondary} />
              </View>
              <View style={styles.rowText}>
                <Text style={styles.label}>{t(item.label)}</Text>
                <Text style={styles.hint}>{t(item.hint)}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
            </Pressable>
          ))}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: Colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingHorizontal: 18, paddingTop: 10, paddingBottom: 28, borderTopWidth: 1, borderColor: Colors.border,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: Colors.border, marginBottom: 14 },
  title: { color: Colors.text, fontSize: 20, fontWeight: '700', fontFamily: 'serif', marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60, paddingVertical: 8, borderRadius: 14 },
  rowPressed: { backgroundColor: Colors.surfaceSecondary },
  iconBox: {
    width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
    backgroundColor: Colors.surface,
  },
  rowText: { flex: 1 },
  label: { color: Colors.text, fontSize: 15, fontWeight: '700' },
  hint: { color: Colors.textSecondary, fontSize: 12, marginTop: 2 },
});
