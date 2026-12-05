
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';

import Colors from '../../../constants/Colors';
import useOwnerStaff from './useOwnerStaff';

const AddBarberModal = () => {
  const navigation = useNavigation();

  const { addBarber, actionLoading } = useOwnerStaff();

  const [phoneNumber, setPhoneNumber] = useState('');
  const [error, setError] = useState('');

  const handleAddBarber = async () => {
    setError('');

    const cleanedPhone = phoneNumber.trim().replace(/\s+/g, '');

    if (!/^\+?[0-9]{11,13}$/.test(cleanedPhone)) {
      setError('Enter a valid phone number with 11–13 digits.');
      return;
    }

    const result = await addBarber({
      phoneNumber: cleanedPhone,
    });

    if (!result.success) {
      setError(result.message);
      return;
    }

    Alert.alert(
      'Barber Added',
      result.message || 'The barber has been added to your team.',
      [{ text: 'Done', onPress: () => navigation.goBack() }]
    );
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.header}>
        <Pressable
          onPress={() => navigation.goBack()}
          style={styles.closeButton}
        >
          <Ionicons name="close" size={22} color={Colors.text} />
        </Pressable>

        <Text style={styles.headerTitle}>Add Barber</Text>

        <View style={styles.closeButton} />
      </View>

      <View style={styles.content}>
        <View style={styles.iconContainer}>
          <Ionicons
            name="person-add-outline"
            size={30}
            color={Colors.secondary}
          />
        </View>

        <Text style={styles.title}>Grow your team</Text>

        <Text style={styles.description}>
          Enter the phone number linked to the barber's Trimly account.
          They must already be registered as a barber.
        </Text>

        <Text style={styles.label}>Barber's phone number</Text>

        <View style={[styles.inputContainer, error && styles.inputError]}>
          <Ionicons
            name="call-outline"
            size={19}
            color={Colors.textMuted}
          />

          <TextInput
            style={styles.input}
            value={phoneNumber}
            onChangeText={(value) => {
              setPhoneNumber(value);
              if (error) setError('');
            }}
            placeholder="+923001234567"
            placeholderTextColor={Colors.textMuted}
            keyboardType="phone-pad"
            autoCapitalize="none"
            editable={!actionLoading}
          />
        </View>

        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        <View style={styles.infoRow}>
          <Ionicons
            name="information-circle-outline"
            size={17}
            color={Colors.textSecondary}
          />
          <Text style={styles.infoText}>
            Make sure the number belongs to the barber's registered account.
          </Text>
        </View>

        <Pressable
          style={[
            styles.submitButton,
            actionLoading && styles.submitDisabled,
          ]}
          onPress={handleAddBarber}
          disabled={actionLoading}
        >
          {actionLoading ? (
            <ActivityIndicator color={Colors.white} />
          ) : (
            <>
              <Text style={styles.submitText}>Add to Team</Text>
              <Ionicons
                name="arrow-forward"
                size={18}
                color={Colors.white}
              />
            </>
          )}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    height: 58,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  closeButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.text,
  },
  content: {
    padding: 24,
    paddingTop: 35,
  },
  iconContainer: {
    width: 62,
    height: 62,
    borderRadius: 18,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 22,
  },
  title: {
    fontSize: 25,
    fontWeight: '700',
    color: Colors.text,
  },
  description: {
    fontSize: 13,
    color: Colors.textSecondary,
    lineHeight: 21,
    marginTop: 9,
    marginBottom: 30,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.text,
    marginBottom: 9,
  },
  inputContainer: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 14,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 11,
  },
  inputError: {
    borderColor: Colors.error,
  },
  input: {
    flex: 1,
    fontSize: 14,
    color: Colors.text,
  },
  errorText: {
    color: Colors.error,
    fontSize: 12,
    marginTop: 8,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 17,
  },
  infoText: {
    flex: 1,
    color: Colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
  },
  submitButton: {
    height: 52,
    backgroundColor: Colors.primary,
    borderRadius: 11,
    marginTop: 30,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
  submitDisabled: {
    opacity: 0.65,
  },
  submitText: {
    color: Colors.white,
    fontSize: 14,
    fontWeight: '600',
  },
});

export default AddBarberModal;
