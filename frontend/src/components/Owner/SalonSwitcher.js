import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Colors from '../../constants/Colors';

// Lets an owner with several salons choose the one every owner screen works on.
export default function SalonSwitcher({ visible, salons, activeId, onSelect, onClose }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={styles.sheet} accessibilityViewIsModal>
          <Text style={styles.title} accessibilityRole="header">Choose a salon</Text>
          {salons.map((salon) => {
            const on = salon._id === activeId;
            return (
              <Pressable key={salon._id} style={[styles.row, on && styles.rowOn]} accessibilityRole="radio"
                accessibilityState={{ checked: on }} accessibilityLabel={salon.name}
                onPress={() => { onSelect(salon._id); onClose(); }}>
                <View style={styles.text}>
                  <Text style={styles.name} numberOfLines={2}>{salon.name}</Text>
                  {!!(salon.area || salon.city) && (
                    <Text style={styles.place} numberOfLines={1}>{[salon.area, salon.city].filter(Boolean).join(', ')}</Text>
                  )}
                </View>
                <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={22}
                  color={on ? Colors.secondary : Colors.textSecondary} />
              </Pressable>
            );
          })}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(17,16,15,0.55)' },
  sheet: { padding: 20, paddingBottom: 28, gap: 8, borderTopLeftRadius: 24, borderTopRightRadius: 24,
    backgroundColor: Colors.background },
  title: { marginBottom: 6, fontSize: 20, fontWeight: '700', color: Colors.text },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 62, paddingHorizontal: 16, paddingVertical: 10,
    borderRadius: 16, backgroundColor: Colors.surface, borderWidth: 1.5, borderColor: Colors.surface },
  rowOn: { borderColor: Colors.secondary },
  text: { flex: 1 },
  name: { fontSize: 16, fontWeight: '700', color: Colors.text },
  place: { marginTop: 2, fontSize: 13, color: Colors.textSecondary },
});
