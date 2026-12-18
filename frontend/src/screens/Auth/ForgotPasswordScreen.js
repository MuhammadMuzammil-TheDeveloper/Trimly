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

const COLORS = {
  background: '#F5F3ED',
  dark: '#181614',
  gold: '#E5C583',
  goldDark: '#B99A5B',
  white: '#FFFFFF',
  text: '#24211D',
  textSecondary: '#77716A',
  muted: '#A39D94',
  border: '#E9E5DC',
  error: '#C34F4F',
  successBg: '#F1F7F1',
  success: '#3E7D4F',
};

const RESEND_SECONDS = 60;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const ForgotPasswordScreen = ({ navigation }) => {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  // Resend countdown
  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setTimeout(() => setCooldown(cooldown - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const handleSend = async () => {
    setError('');

    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail) {
      setError('Please enter your email address.');
      return;
    }

    if (!EMAIL_REGEX.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    try {
      setIsLoading(true);
      await authService.forgotPassword(cleanEmail);
      setSent(true);
      setCooldown(RESEND_SECONDS);
    } catch (err) {
      setError(
        err.response?.data?.error?.message ||
          err.response?.data?.message ||
          'Could not send the reset link. Please try again.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const goToLogin = () => navigation.navigate('Login');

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
          {/* Hero */}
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
                name={sent ? 'mail-open-outline' : 'key-outline'}
                size={28}
                color={COLORS.gold}
              />
            </View>

            <Text style={styles.eyebrow}>ACCOUNT RECOVERY</Text>
            <Text style={styles.heading}>
              {sent ? 'Check your ' : 'Forgot your '}
              <Text style={styles.headingAccent}>
                {sent ? 'inbox' : 'password?'}
              </Text>
            </Text>
            <Text style={styles.subheading}>
              {sent
                ? 'We have sent a password reset link if the email is registered.'
                : "No worries. Enter your email and we'll send you a link to reset it."}
            </Text>
          </View>

          {/* Card */}
          <View style={styles.formCard}>
            {!sent ? (
              <>
                <View style={styles.field}>
                  <Text style={styles.label}>EMAIL ADDRESS</Text>

                  <View style={styles.inputContainer}>
                    <Ionicons
                      name="mail-outline"
                      size={19}
                      color={COLORS.goldDark}
                    />

                    <TextInput
                      style={styles.input}
                      value={email}
                      onChangeText={value => {
                        setEmail(value);
                        setError('');
                      }}
                      placeholder="Enter your registered email"
                      placeholderTextColor={COLORS.muted}
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="email-address"
                      returnKeyType="send"
                      onSubmitEditing={handleSend}
                    />
                  </View>
                </View>

                {error ? (
                  <View style={styles.errorContainer}>
                    <Ionicons
                      name="alert-circle-outline"
                      size={17}
                      color={COLORS.error}
                    />
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                ) : null}

                <TouchableOpacity
                  style={[styles.primaryButton, isLoading && styles.disabled]}
                  onPress={handleSend}
                  disabled={isLoading}
                  activeOpacity={0.85}
                >
                  {isLoading ? (
                    <ActivityIndicator color={COLORS.dark} />
                  ) : (
                    <>
                      <Text style={styles.primaryButtonText}>
                        Send Reset Link
                      </Text>
                      <Ionicons
                        name="paper-plane-outline"
                        size={18}
                        color={COLORS.dark}
                      />
                    </>
                  )}
                </TouchableOpacity>
              </>
            ) : (
              <>
                <View style={styles.successBox}>
                  <Ionicons
                    name="checkmark-circle"
                    size={22}
                    color={COLORS.success}
                  />
                  <Text style={styles.successText}>
                    If an account exists for{' '}
                    <Text style={styles.successEmail}>
                      {email.trim().toLowerCase()}
                    </Text>
                    , a reset link is on its way. The link expires in 15
                    minutes.
                  </Text>
                </View>

                <View style={styles.tips}>
                  <Text style={styles.tip}>• Check your spam or junk folder.</Text>
                  <Text style={styles.tip}>
                    • Make sure you typed the right email address.
                  </Text>
                </View>

                {error ? (
                  <View style={styles.errorContainer}>
                    <Ionicons
                      name="alert-circle-outline"
                      size={17}
                      color={COLORS.error}
                    />
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                ) : null}

                <TouchableOpacity
                  style={[
                    styles.primaryButton,
                    (cooldown > 0 || isLoading) && styles.disabled,
                  ]}
                  onPress={handleSend}
                  disabled={cooldown > 0 || isLoading}
                  activeOpacity={0.85}
                >
                  {isLoading ? (
                    <ActivityIndicator color={COLORS.dark} />
                  ) : (
                    <Text style={styles.primaryButtonText}>
                      {cooldown > 0
                        ? `Resend in ${cooldown}s`
                        : 'Resend Link'}
                    </Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.changeEmail}
                  onPress={() => navigation.navigate('ResetPassword')}
                  activeOpacity={0.7}
                >
                  <Text style={styles.linkText}>I have a reset code</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.changeEmail}
                  onPress={() => {
                    setSent(false);
                    setError('');
                  }}
                  activeOpacity={0.7}
                >
                  <Text style={styles.linkText}>Use a different email</Text>
                </TouchableOpacity>
              </>
            )}

            <View style={styles.footerRow}>
              <Text style={styles.footerText}>Remembered it?</Text>
              <TouchableOpacity onPress={goToLogin} activeOpacity={0.7}>
                <Text style={styles.linkText}> Back to Sign In</Text>
              </TouchableOpacity>
            </View>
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

  hero: {
    backgroundColor: COLORS.dark,
    paddingHorizontal: 25,
    paddingTop: 12,
    paddingBottom: 48,
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
    overflow: 'hidden',
  },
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
  inputContainer: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FCFBF8',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 15,
  },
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

  primaryButton: {
    minHeight: 56,
    backgroundColor: COLORS.gold,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  disabled: { opacity: 0.6 },
  primaryButtonText: { color: COLORS.dark, fontSize: 15, fontWeight: '700' },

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

export default ForgotPasswordScreen;
