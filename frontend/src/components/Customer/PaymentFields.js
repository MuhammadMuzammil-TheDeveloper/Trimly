import { ui } from '../../theme/luxury';
import React from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import Colors from '../../constants/Colors';

function Field({ label, error, style, styles, ...props }) {
  return (
    <View style={style}>
      <Text style={styles.label}>{label}</Text>
      <TextInput style={[styles.input, error && styles.inputError]} placeholderTextColor={Colors.textMuted}
        accessibilityLabel={label} {...props} />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

export default function PaymentFields({ form, compact = false }) {
  const styles = compact ? sheet : screen;
  const bind = key => ({
    styles, value: form.values[key], onChangeText: form.edit(key), error: form.errors[key],
  });
  return (
    <>
      <Field {...bind('cardholder')} label="Cardholder name" placeholder="Name on card" autoCapitalize="words" />
      <Field {...bind('cardNumber')} style={styles.gap} label="Card number" placeholder="0000 0000 0000 0000"
        keyboardType="number-pad" maxLength={19} />
      <View style={[layout.row, styles.gap]}>
        <Field {...bind('expiry')} style={layout.half} label="Expiry" placeholder="MM/YY"
          keyboardType="number-pad" maxLength={5} />
        <Field {...bind('cvv')} style={layout.half} label="CVV" placeholder="123"
          keyboardType="number-pad" secureTextEntry maxLength={4} />
      </View>
    </>
  );
}

const layout = StyleSheet.create({
  row: { flexDirection: 'row', gap: 12 },
  half: { flex: 1 },
});
const sheet = StyleSheet.create({
  label: { marginBottom: 6, ...ui.type.caption, color: ui.c.onCardMuted },
  input: { paddingHorizontal: 14, color: Colors.text, ...ui.field, fontSize: 16 },
  inputError: { borderColor: Colors.error },
  error: { color: Colors.error, fontSize: 12, marginTop: 4 },
  gap: { marginTop: 12 },
});
const screen = StyleSheet.create({
  label: { marginBottom: 7, ...ui.type.caption, color: ui.c.onCardMuted },
  input: { height: 48, paddingHorizontal: 13, color: Colors.text, ...ui.field, fontSize: 16 },
  inputError: { borderColor: '#B33A3A' },
  error: { color: '#B33A3A', fontSize: 11, marginTop: 5 },
  gap: { marginTop: 14 },
});
