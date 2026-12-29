import { ui, touch } from '../../theme/luxury';
import React from 'react';
import {
  KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { localRupees as money } from '../../utils/formatMoney';
import Colors from '../../constants/Colors';
import usePaymentForm from '../../hooks/usePaymentForm';
import PaymentFields from './PaymentFields';


// Off-peak: the barber is not working, so the deposit is paid first and the barber answers later.
// The card details stay in this form and are cleared as soon as the customer pays.
export default function DepositSheet({ visible, amount, busy = false, onClose, onPay }) {
  const form = usePaymentForm();

  const pay = () => {
    if (busy || !form.validate()) return;
    form.clear();
    onPay();
  };

  const close = () => { if (!busy) { form.clear(); onClose(); } };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <Pressable style={touch(styles.backdrop)} onPress={close} accessibilityLabel="Close payment">
        {/* Android is edge-to-edge, so the window does not resize for the keyboard by itself. */}
        <KeyboardAvoidingView behavior="padding" style={styles.wrap}>
          <Pressable style={touch(styles.sheet)} onPress={() => {}}>
            <View style={styles.handle} />
            <Text style={styles.title}>Pay the deposit</Text>
            <Text style={styles.amount}>{money(amount)}</Text>
            <Text style={styles.muted}>
              The barber is not working right now, so the deposit is paid first. The barber confirms your visit later.
              If they decline or do not answer, the deposit is refunded.
            </Text>

            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={styles.form}>
              <PaymentFields form={form} compact />
              <View style={styles.notice}>
                <Ionicons name="information-circle-outline" size={16} color={Colors.textSecondary} />
                <Text style={styles.noticeText}>Demo payment only. No real card transaction will occur.</Text>
              </View>
            </ScrollView>

            <Pressable accessibilityRole="button" disabled={busy} onPress={pay}
              style={touch([styles.pay, busy && styles.dim])}>
              <Ionicons name="lock-closed" size={16} color={Colors.accent} />
              <Text style={styles.payText}>Pay {money(amount)} and send request</Text>
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  wrap: { flex: 1, width: '100%', justifyContent: 'flex-end' },
  sheet: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 24, maxHeight: '92%', flexShrink: 1, ...ui.sheet },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    marginBottom: 14,
    backgroundColor: ui.c.cardDivider,
  },
  title: { color: Colors.text, fontSize: 20, fontWeight: '700', fontFamily: 'serif' },
  amount: { color: Colors.textGold, fontSize: 30, fontWeight: '800', marginVertical: 6 },
  muted: { color: Colors.textSecondary, fontSize: 12, lineHeight: 18 },
  form: { marginTop: 14, flexShrink: 1 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14 },
  noticeText: { color: Colors.textSecondary, fontSize: 12, flex: 1 },
  pay: { flexDirection: 'row', gap: 8, marginTop: 16, ...ui.action },
  payText: { color: Colors.accent, fontSize: 15, fontWeight: '800' },
  dim: { opacity: 0.5 },
});
