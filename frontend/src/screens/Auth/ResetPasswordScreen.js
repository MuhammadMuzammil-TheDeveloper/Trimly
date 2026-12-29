import { ui } from '../../theme/luxury';
import { authColors as COLORS } from '../../theme/auth';
import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  KeyboardAvoidingView,
  ScrollView,
  StatusBar,
  ActivityIndicator,
  Platform,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import authService from '../../services/authService';

const ResetPasswordScreen = ({ navigation, route }) => {
  const linkToken = String(route?.params?.token || '');
  const linkEmail = route?.params?.email || '';

  const [email, setEmail] = useState(linkEmail);
  const [token, setToken] = useState(linkToken);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [done, setDone] = useState(false);

  // The emailed link can arrive while this screen is already open.
  useEffect(() => {
    if (linkToken) setToken(linkToken);
    if (linkEmail) setEmail(linkEmail);
  }, [linkToken, linkEmail]);

  const handleReset = async () => {
    setError('');

    if (!email.trim()) {
      setError('Enter your email address.');
      return;
    }
    if (!/^\d{6}$/.test(token)) {
      setError('Enter the 6-digit code from your email.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }

    try {
      setIsLoading(true);
      await authService.resetPassword({
        email: email.trim().toLowerCase(),
        token,
        newPassword: password,
      });
      setDone(true);
    } catch (err) {
      setError(
        err.response?.data?.error?.message ||
          err.response?.data?.message ||
          'Could not reset the password. Request a new code and try again.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const goToLogin = () => navigation.navigate('Login');

  const renderPasswordField = (label, value, setValue, placeholder, last) => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.inputContainer}>
        <Ionicons name="lock-closed-outline" size={19} color={COLORS.goldDark} />
        <TextInput
          style={styles.input}
          value={value}
          onChangeText={text => {
            setValue(text);
            setError('');
          }}
          placeholder={placeholder}
          placeholderTextColor={COLORS.muted}
          secureTextEntry={!showPassword}
          autoCapitalize="none"
          returnKeyType={last ? 'done' : 'next'}
          onSubmitEditing={last ? handleReset : undefined}
        />
        {!last ? (
          <TouchableOpacity onPress={() => setShowPassword(v => !v)} hitSlop={10}>
            <Ionicons
              name={showPassword ? 'eye-off-outline' : 'eye-outline'}
              size={19}
              color={COLORS.muted}
            />
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.dark} />

      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.hero}>
            <View style={styles.orbitOuter} />
            <View style={styles.orbitInner} />

            <TouchableOpacity
              style={styles.backButton}
              onPress={() => navigation.goBack()}
              activeOpacity={0.7}
            >
              <Ionicons name="arrow-back" size={20} color={COLORS.gold} />
            </TouchableOpacity>

            <View style={styles.iconCircle}>
              <Ionicons
                name={done ? 'checkmark-done-outline' : 'lock-closed-outline'}
                size={28}
                color={COLORS.gold}
              />
            </View>

            <Text style={styles.eyebrow}>ACCOUNT RECOVERY</Text>
            <Text style={styles.heading}>
              {done ? 'Password ' : 'Set a new '}
              <Text style={styles.headingAccent}>
                {done ? 'updated' : 'password'}
              </Text>
            </Text>
            <Text style={styles.subheading}>
              {done
                ? 'You can now sign in with your new password.'
                : 'Choose a password you have not used before.'}
            </Text>
          </View>

          <View style={styles.formCard}>
            {done ? (
              <TouchableOpacity
                style={styles.primaryButton}
                onPress={goToLogin}
                activeOpacity={0.85}
              >
                <Text style={styles.primaryButtonText}>Go to Sign In</Text>
              </TouchableOpacity>
            ) : (
              <>
                {!linkEmail ? (
                  <View style={styles.field}>
                    <Text style={styles.label}>EMAIL ADDRESS</Text>
                    <View style={styles.inputContainer}>
                      <Ionicons name="mail-outline" size={19} color={COLORS.goldDark} />
                      <TextInput
                        style={styles.input}
                        value={email}
                        onChangeText={text => {
                          setEmail(text);
                          setError('');
                        }}
                        placeholder="Your account email"
                        placeholderTextColor={COLORS.muted}
                        keyboardType="email-address"
                        autoCapitalize="none"
                        autoCorrect={false}
                      />
                    </View>
                  </View>
                ) : null}

                {!linkToken ? (
                  <View style={styles.field}>
                    <Text style={styles.label}>RESET CODE</Text>
                    <View style={styles.inputContainer}>
                      <Ionicons name="key-outline" size={19} color={COLORS.goldDark} />
                      <TextInput
                        style={styles.input}
                        value={token}
                        onChangeText={text => {
                          setToken(text.replace(/\D/g, ''));
                          setError('');
                        }}
                        placeholder="6-digit code from your email"
                        placeholderTextColor={COLORS.muted}
                        keyboardType="number-pad"
                        maxLength={6}
                      />
                    </View>
                  </View>
                ) : null}

                {renderPasswordField('NEW PASSWORD', password, setPassword, 'At least 6 characters', false)}
                {renderPasswordField('CONFIRM PASSWORD', confirm, setConfirm, 'Re-enter the password', true)}

                {error ? (
                  <View style={styles.errorContainer}>
                    <Ionicons name="alert-circle-outline" size={17} color={COLORS.error} />
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                ) : null}

                <TouchableOpacity
                  style={[styles.primaryButton, isLoading && styles.disabled]}
                  onPress={handleReset}
                  disabled={isLoading}
                  activeOpacity={0.85}
                >
                  {isLoading ? (
                    <ActivityIndicator color={ui.c.onAction} />
                  ) : (
                    <Text style={styles.primaryButtonText}>Reset Password</Text>
                  )}
                </TouchableOpacity>

                <View style={styles.footerRow}>
                  <Text style={styles.footerText}>Remembered it?</Text>
                  <TouchableOpacity onPress={goToLogin} activeOpacity={0.7}>
                    <Text style={styles.linkText}> Back to Sign In</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.background },
  container: { flex: 1 },
  scrollContent: { flexGrow: 1, paddingBottom: 25 },

  hero: { paddingHorizontal: 25, paddingTop: 12, paddingBottom: 48, overflow: 'hidden', ...ui.hero },
  orbitOuter: {
    position: 'absolute',
    width: 210,
    height: 210,
    borderRadius: 105,
    borderWidth: 1,
    borderColor: 'rgba(229,197,131,0.10)',
    right: -105,
    top: 70,
  },
  orbitInner: {
    position: 'absolute',
    width: 145,
    height: 145,
    borderRadius: 73,
    borderWidth: 1,
    borderColor: 'rgba(229,197,131,0.10)',
    right: -72,
    top: 102,
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(229,197,131,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  iconCircle: {
    width: 62,
    height: 62,
    borderRadius: 31,
    borderWidth: 1,
    borderColor: 'rgba(229,197,131,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 28,
    marginBottom: 22,
  },
  eyebrow: {
    color: COLORS.gold,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 2.5,
    marginBottom: 12,
  },
  heading: {
    color: COLORS.white,
    fontSize: 32,
    fontWeight: '600',
    lineHeight: 40,
    letterSpacing: -0.8,
  },
  headingAccent: { color: COLORS.gold },
  subheading: {
    color: '#B7B0A5',
    fontSize: 14,
    lineHeight: 21,
    marginTop: 12,
  },

  formCard: {
    backgroundColor: COLORS.white,
    marginHorizontal: 18,
    marginTop: -23,
    borderRadius: 22,
    paddingHorizontal: 22,
    paddingTop: 27,
    paddingBottom: 25,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.07,
    shadowRadius: 15,
    elevation: 5,
  },
  field: { marginBottom: 22 },
  label: {
    color: COLORS.textSecondary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.2,
    marginBottom: 10,
  },
  inputContainer: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 15, ...ui.field },
  input: {
    flex: 1,
    color: COLORS.text,
    fontSize: 14,
    paddingVertical: 14,
    paddingHorizontal: 11,
  },
  errorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF4F2',
    borderRadius: 9,
    padding: 11,
    marginBottom: 15,
    gap: 7,
  },
  errorText: { color: COLORS.error, fontSize: 12, flex: 1, lineHeight: 18 },

  primaryButton: { flexDirection: 'row', gap: 10, ...ui.action },
  disabled: { opacity: 0.6 },
  primaryButtonText: ui.actionText,

  successBox: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: COLORS.successBg,
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
  },
  successText: {
    flex: 1,
    color: COLORS.text,
    fontSize: 13,
    lineHeight: 19,
  },
  successEmail: { fontWeight: '700' },
  tips: { marginBottom: 20, gap: 4 },
  tip: { color: COLORS.textSecondary, fontSize: 12, lineHeight: 18 },
  changeEmail: { alignSelf: 'center', marginTop: 16 },

  footerRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 25,
  },
  footerText: { color: COLORS.textSecondary, fontSize: 13 },
  linkText: { color: COLORS.goldDark, fontSize: 14, fontWeight: '700' },
});

export default ResetPasswordScreen;

