import { ui } from '../../theme/luxury';
import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';
import useAuthStore from '../../store/useAuthStore';
import { getConfirmation,clearConfirmation,} from '../../services/firebase';
import { friendlyMessage, toast } from '../../utils/toast';

const VerificationScreen = ({ route, navigation }) => {
const { registrationData } = route.params;
const confirmation = getConfirmation();

  const { registerWithOtp, isLoading } = useAuthStore();

  const [otp, setOtp] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);

  const handleVerify = async () => {
    if (otp.length !== 6) {
      toast.warning('Please enter the 6-digit code.');
      return;
    }

    // The pending code is kept in memory only, so an app restart loses it.
    if (!confirmation) {
      Alert.alert(
        'Request a new code',
        'This verification has expired. Go back and request a new code.',
        [{ text: 'Go back', onPress: () => navigation.goBack() }]
      );
      return;
    }

    try {
      setIsVerifying(true);

      // Verify OTP with Firebase
      const credential = await confirmation.confirm(otp);

      // Get Firebase ID token
      const idToken = await credential.user.getIdToken();

      // Register user through backend
      const response = await registerWithOtp(idToken, registrationData);

      if (response.success) {
  clearConfirmation();

  toast.success('Your account has been created successfully!');
}else {
        toast.error(friendlyMessage(response.error, "We couldn't create your account. Please try again."));
      }

    } catch (error) {
      toast.error(friendlyMessage(error.message, 'That code is wrong or has expired.'));
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.content}>
        <Text style={styles.title}>Verify Your Number</Text>

        <Text style={styles.subtitle}>
          Enter the 6-digit verification code sent to
          {'\n'}
          {registrationData.phone}
        </Text>

        <TextInput
          style={styles.otpInput}
          placeholder="000000"
          keyboardType="number-pad"
          maxLength={6}
          value={otp}
          onChangeText={setOtp}
          textAlign="center"
        />

        <TouchableOpacity
          style={styles.button}
          onPress={handleVerify}
          disabled={isVerifying || isLoading}
        >
          {isVerifying || isLoading ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.buttonText}>Verify & Register</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.backText}>Back to Registration</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, ...ui.canvas },
  content: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 25,
  },
  title: { textAlign: 'center', marginBottom: 12, ...ui.heading },
  subtitle: { fontSize: 15, textAlign: 'center', lineHeight: 23, marginBottom: 35, color: ui.c.onCardMuted },
  otpInput: {
    height: 60,
    borderWidth: 1,
    backgroundColor: '#FFFFFF',
    fontSize: 24,
    letterSpacing: 10,
    marginBottom: 25,
    borderColor: ui.c.cardDivider,
    color: ui.c.onCard,
    borderRadius: ui.radius.md,
  },
  button: { height: 55, ...ui.action },
  buttonText: ui.actionText,
  backText: {
    textAlign: 'center',
    color: '#777777',
    marginTop: 25,
    fontSize: 14,
  },
});

export default VerificationScreen;