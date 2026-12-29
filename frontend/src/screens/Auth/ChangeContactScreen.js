import { ui, touch } from '../../theme/luxury';

import React, { useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  Pressable,
  ScrollView,
  StatusBar,
  ActivityIndicator,
  KeyboardAvoidingView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import useAuthStore from '../../store/useAuthStore';
import authService from '../../services/authService';
import { firebaseAuth, signInWithPhoneNumber } from '../../services/firebase';
import Colors from '../../constants/Colors';
import { toast } from '../../utils/toast';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^0\d{10}$/;

// Changes the signed-in user's email or phone. The new one is verified first:
// email by a code we send, phone by a Firebase OTP.
const ChangeContactScreen = ({ navigation, route }) => {
  const isEmail = route?.params?.type === 'email';
  const label = isEmail ? 'email address' : 'phone number';
  const { user, token, updateUser } = useAuthStore();

  const [value, setValue] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const confirmation = useRef(null);

  const run = async (work) => {
    setError('');
    setBusy(true);
    try {
      await work();
    } catch (err) {
      setError(
        err.response?.data?.error?.message ||
          err.message ||
          'Something went wrong. Please try again.'
      );
    } finally {
      setBusy(false);
    }
  };

  const sendCode = () => {
    const next = isEmail ? value.trim().toLowerCase() : value.replace(/[\s-]/g, '');
    if (isEmail ? !EMAIL_REGEX.test(next) : !PHONE_REGEX.test(next)) {
      setError(isEmail ? 'Enter a valid email address.' : 'Enter an 11-digit phone number, like 03001234567.');
      return;
    }
    if (!password) {
      setError('Enter your current password.');
      return;
    }
    run(async () => {
      if (isEmail) {
        await authService.requestEmailChange({ newEmail: next, currentPassword: password }, token);
      } else {
        await authService.checkPhoneChange({ newPhone: next, currentPassword: password }, token);
        confirmation.current = await signInWithPhoneNumber(firebaseAuth, `+92${next.slice(1)}`);
      }
      setCode('');
      setSentTo(next);
    });
  };

  const verify = () => {
    if (!/^\d{6}$/.test(code)) {
      setError('Enter the 6-digit code.');
      return;
    }
    run(async () => {
      if (isEmail) {
        await authService.verifyEmailChange({ code }, token);
        updateUser({ email: sentTo });
      } else {
        const credential = await confirmation.current.confirm(code);
        const idToken = await credential.user.getIdToken();
        await authService.verifyPhoneChange({ newPhone: sentTo, currentPassword: password, idToken }, token);
        updateUser({ phone: sentTo });
      }
      toast.success(`Your ${label} has been changed.`);
      navigation.goBack();
    });
  };

  const field = (title, props) => (
    <View style={styles.field}>
      <Text style={styles.label}>{title}</Text>
      <TextInput
        style={styles.input}
        placeholderTextColor={Colors.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        editable={!busy}
        {...props}
      />
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle="light-content" backgroundColor={Colors.primary} />

      <View style={styles.header}>
        <Pressable
          style={touch(styles.back)}
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          hitSlop={8}
        >
          <Ionicons name="arrow-back" size={20} color={Colors.accent} />
        </Pressable>
        <Text style={styles.headerTitle} accessibilityRole="header">Change {label}</Text>
        <View style={styles.back} />
      </View>

      <KeyboardAvoidingView style={styles.body} behavior="padding">
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.note}>
            Current: {(isEmail ? user?.email : user?.phone) || 'Not added'}
          </Text>

          {!sentTo ? (
            <>
              {field(`New ${label}`, {
                value,
                onChangeText: (text) => { setValue(text); setError(''); },
                placeholder: isEmail ? 'name@example.com' : '03001234567',
                keyboardType: isEmail ? 'email-address' : 'phone-pad',
              })}
              {field('Current password', {
                value: password,
                onChangeText: (text) => { setPassword(text); setError(''); },
                placeholder: 'Your password',
                secureTextEntry: true,
              })}
              <Text style={styles.note}>After a change, you can change it again only after 15 days.</Text>
            </>
          ) : (
            <>
              <Text style={styles.note}>Enter the 6-digit code sent to {sentTo}.</Text>
              {field('Code', {
                value: code,
                onChangeText: (text) => { setCode(text.replace(/\D/g, '')); setError(''); },
                placeholder: '000000',
                keyboardType: 'number-pad',
                maxLength: 6,
              })}
            </>
          )}

          {!!error && <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}

          <Pressable
            style={touch([styles.button, busy && styles.disabled])}
            onPress={sentTo ? verify : sendCode}
            disabled={busy}
            accessibilityRole="button"
          >
            {busy ? (
              <ActivityIndicator color={ui.c.onAction} />
            ) : (
              <Text style={styles.buttonText}>{sentTo ? 'Verify and update' : 'Send code'}</Text>
            )}
          </Pressable>

          {!!sentTo && (
            <Pressable
              style={touch(styles.link)}
              onPress={() => { setSentTo(''); setError(''); }}
              disabled={busy}
              accessibilityRole="button"
            >
              <Text style={styles.linkText}>Start again</Text>
            </Pressable>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.primary },
  body: { flex: 1, ...ui.canvas },
  content: { padding: 20, paddingBottom: 40 },
  header: {
    height: 58,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  back: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 16, fontWeight: '600', color: Colors.textLight },
  note: { color: Colors.textSecondary, fontSize: 13, lineHeight: 19, marginBottom: 16 },
  field: { marginBottom: 16 },
  label: { color: Colors.textSecondary, fontSize: 12, fontWeight: '700', marginBottom: 8 },
  input: { color: Colors.text, fontSize: 15, paddingHorizontal: 15, paddingVertical: 14, ...ui.field },
  error: { color: '#B33A3A', fontSize: 13, marginBottom: 14 },
  button: { ...ui.action },
  disabled: { opacity: 0.6 },
  buttonText: ui.actionText,
  link: { alignSelf: 'center', marginTop: 18 },
  linkText: { color: Colors.textGold, fontSize: 14, fontWeight: '700' },
});

export default ChangeContactScreen;
