import React, { useState } from 'react';
import {
  KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Colors from '../../constants/Colors';
import { formatCardNumber, formatCvv, formatExpiry, validateCard } from '../../utils/cardForm';

const money = value => 'Rs. ' + Number(value || 0).toLocaleString();

const Field = ({ label, error, style, ...props }) => (
  <View style={style}>
    <Text style={styles.label}>{label}</Text>
    <TextInput style={[styles.input, error && styles.inputError]} placeholderTextColor={Colors.textMuted}
      accessibilityLabel={label} {...props} />
    {error ? <Text style={styles.error}>{error}</Text> : null}
  </View>
);

// Off-peak: the barber is not working, so the deposit is paid first and the barber answers later.
// The card details stay in this form and are cleared as soon as the customer pays.
export default function DepositSheet({ visible, amount, busy = false, onClose, onPay }) {
  const [cardholder, setCardholder] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvv, setCvv] = useState('');
  const [errors, setErrors] = useState({});

  const clear = () => { setCardholder(''); setCardNumber(''); setExpiry(''); setCvv(''); setErrors({}); };
  const edit = (setter, key, format = value => value) => value => {
    setter(format(value));
    if (errors[key]) setErrors(prev => ({ ...prev, [key]: undefined }));
  };

  const pay = () => {
    if (busy) return;
    const found = validateCard({ cardholder, cardNumber, expiry, cvv });
    setErrors(found);
    if (Object.keys(found).length) return;
    clear();
    onPay();
  };

  const close = () => { if (!busy) { clear(); onClose(); } };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel="Close payment">
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.wrap}>
          <Pressable style={styles.sheet} onPress={() => {}}>
            <View style={styles.handle} />
            <Text style={styles.title}>Pay the deposit</Text>
            <Text style={styles.amount}>{money(amount)}</Text>
            <Text style={styles.muted}>
              The barber is not working right now, so the deposit is paid first. The barber confirms your visit later.
              If they decline or do not answer, the deposit is refunded.
            </Text>

            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} style={styles.form}>
              <Field label="Cardholder name" placeholder="Name on card" value={cardholder} autoCapitalize="words"
                onChangeText={edit(setCardholder, 'cardholder')} error={errors.cardholder} />
              <Field style={styles.gap} label="Card number" placeholder="0000 0000 0000 0000" value={cardNumber}
                keyboardType="number-pad" maxLength={19} onChangeText={edit(setCardNumber, 'cardNumber', formatCardNumber)}
                error={errors.cardNumber} />
              <View style={[styles.row, styles.gap]}>
                <Field style={styles.half} label="Expiry" placeholder="MM/YY" value={expiry} keyboardType="number-pad"
                  maxLength={5} onChangeText={edit(setExpiry, 'expiry', formatExpiry)} error={errors.expiry} />
                <Field style={styles.half} label="CVV" placeholder="123" value={cvv} keyboardType="number-pad" secureTextEntry
                  maxLength={4} onChangeText={edit(setCvv, 'cvv', formatCvv)} error={errors.cvv} />
              </View>
              <View style={styles.notice}>
                <Ionicons name="information-circle-outline" size={16} color={Colors.textSecondary} />
                <Text style={styles.noticeText}>Demo payment only. No real card transaction will occur.</Text>
              </View>
            </ScrollView>

            <Pressable accessibilityRole="button" disabled={busy} onPress={pay}
              style={[styles.pay, busy && styles.dim]}>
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
  wrap: { width: '100%' },
  sheet: {
    backgroundColor: Colors.background, borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingHorizontal: 20, paddingTop: 10, paddingBottom: 24, maxHeight: '92%',
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: Colors.border, marginBottom: 14 },
  title: { color: Colors.text, fontSize: 20, fontWeight: '700', fontFamily: 'serif' },
  amount: { color: Colors.textGold, fontSize: 30, fontWeight: '800', marginVertical: 6 },
  muted: { color: Colors.textSecondary, fontSize: 12, lineHeight: 18 },
  form: { marginTop: 14 },
  label: { color: Colors.textSecondary, fontSize: 12, fontWeight: '600', marginBottom: 6 },
  input: {
    minHeight: 46, borderWidth: 1, borderColor: Colors.border, borderRadius: 12, paddingHorizontal: 14,
    backgroundColor: Colors.surface, color: Colors.text, fontSize: 15,
  },
  inputError: { borderColor: Colors.error },
  error: { color: Colors.error, fontSize: 12, marginTop: 4 },
  gap: { marginTop: 12 },
  row: { flexDirection: 'row', gap: 12 },
  half: { flex: 1 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14 },
  noticeText: { color: Colors.textSecondary, fontSize: 12, flex: 1 },
  pay: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 52, borderRadius: 14,
    backgroundColor: Colors.primary, marginTop: 16,
  },
  payText: { color: Colors.accent, fontSize: 15, fontWeight: '800' },
  dim: { opacity: 0.5 },
});
