import { bk, press } from '../../constants/bookingTheme';
import React from 'react';
import {
  KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { localRupees as money } from '../../utils/formatMoney';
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
      <Pressable style={press(styles.backdrop)} onPress={close} accessibilityLabel="Close payment">
        {/* Android is edge-to-edge, so the window does not resize for the keyboard by itself. */}
        <KeyboardAvoidingView behavior="padding" style={styles.wrap}>
          <Pressable style={press(styles.sheet)} onPress={() => {}}>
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
                <Ionicons name="information-circle-outline" size={16} color={bk.c.muted} />
                <Text style={styles.noticeText}>Demo payment only. No real card transaction will occur.</Text>
              </View>
            </ScrollView>

            <Pressable accessibilityRole="button" disabled={busy} onPress={pay}
              style={press([styles.pay, busy && styles.dim])}>
              <Ionicons name="lock-closed" size={16} color={bk.c.onGold} />
              <Text style={styles.payText}>Pay {money(amount)} and send request</Text>
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Pressable>
    </Modal>
  );
}

const { c, spacing: p } = bk;
const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: c.scrim, justifyContent: 'flex-end' },
  wrap: { flex: 1, width: '100%', justifyContent: 'flex-end' },
  sheet: { backgroundColor: c.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: p.xl,
    paddingTop: p.md, paddingBottom: p.xl, maxHeight: '92%', flexShrink: 1 },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginBottom: p.lg, backgroundColor: c.border },
  title: bk.title,
  amount: { ...bk.type.title, color: c.goldSoft, marginVertical: p.xs },
  muted: bk.muted,
  form: { marginTop: p.lg, flexShrink: 1 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: p.sm, marginTop: p.lg },
  noticeText: { ...bk.muted, flex: 1 },
  pay: { ...bk.primary, marginTop: p.lg },
  payText: bk.primaryText,
  dim: bk.off,
});
