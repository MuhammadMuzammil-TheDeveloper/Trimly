
import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  ScrollView,
  Pressable,
  StyleSheet,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import Colors from '../../../constants/Colors';

const OwnerWalkInScreen = ({ navigation }) => {
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [service, setService] = useState('');
  const [barber, setBarber] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [notes, setNotes] = useState('');

  const handleSubmit = () => {
    if (!customerName.trim() || !phone.trim() || !service.trim()) {
      Alert.alert(
        'Missing information',
        'Please enter the customer name, phone number, and service.'
      );
      return;
    }

    Alert.alert(
      'Not connected yet',
      'Walk-in creation will be enabled when the backend endpoint is available.'
    );
  };

  const renderInput = (
    label,
    value,
    onChangeText,
    placeholder,
    options = {}
  ) => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={Colors.textMuted}
        style={[
          styles.input,
          options.multiline && styles.multilineInput,
        ]}
        keyboardType={options.keyboardType || 'default'}
        autoCapitalize={options.autoCapitalize || 'sentences'}
        multiline={options.multiline || false}
      />
    </View>
  );

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Pressable
          style={styles.backButton}
          onPress={() => navigation.goBack()}
        >
          <Ionicons name="arrow-back" size={22} color={Colors.text} />
        </Pressable>

        <View>
          <Text style={styles.headerTitle}>New Walk-in</Text>
          <Text style={styles.headerSubtitle}>
            Add a customer without an online booking
          </Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Customer Information</Text>

          {renderInput(
            'Customer Name *',
            customerName,
            setCustomerName,
            'Enter customer name'
          )}

          {renderInput(
            'Phone Number *',
            phone,
            setPhone,
            'Enter phone number',
            { keyboardType: 'phone-pad' }
          )}
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Appointment Details</Text>

          {renderInput(
            'Service *',
            service,
            setService,
            'Enter service name'
          )}

          {renderInput(
            'Barber',
            barber,
            setBarber,
            'Enter barber name'
          )}

          <View style={styles.row}>
            <View style={styles.halfField}>
              {renderInput(
                'Date',
                date,
                setDate,
                'YYYY-MM-DD'
              )}
            </View>

            <View style={styles.halfField}>
              {renderInput(
                'Time',
                time,
                setTime,
                'HH:MM'
              )}
            </View>
          </View>

          {renderInput(
            'Additional Notes',
            notes,
            setNotes,
            'Any special instructions...',
            { multiline: true }
          )}
        </View>

        <View style={styles.notice}>
          <Ionicons
            name="information-circle-outline"
            size={20}
            color={Colors.secondary}
          />
          <Text style={styles.noticeText}>
            Walk-in creation will be connected when the backend API is ready.
          </Text>
        </View>

        <Pressable style={styles.submitButton} onPress={handleSubmit}>
          <Text style={styles.submitText}>Create Walk-in</Text>
          <Ionicons name="arrow-forward" size={18} color={Colors.white} />
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    gap: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  backButton: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: Colors.text,
  },
  headerSubtitle: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 3,
  },
  content: {
    padding: 20,
    paddingBottom: 40,
  },
  section: {
    marginBottom: 26,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 16,
  },
  field: {
    marginBottom: 16,
    flex: 1,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.textSecondary,
    marginBottom: 8,
  },
  input: {
    minHeight: 50,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    color: Colors.text,
    fontSize: 14,
  },
  multilineInput: {
    minHeight: 90,
    paddingTop: 14,
    textAlignVertical: 'top',
  },
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  halfField: {
    flex: 1,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surfaceSecondary,
    padding: 14,
    borderRadius: 12,
    gap: 10,
    marginBottom: 22,
  },
  noticeText: {
    flex: 1,
    color: Colors.textSecondary,
    fontSize: 12,
    lineHeight: 18,
  },
  submitButton: {
    height: 54,
    backgroundColor: Colors.primary,
    borderRadius: 14,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
  submitText: {
    color: Colors.white,
    fontSize: 15,
    fontWeight: '700',
  },
});

export default OwnerWalkInScreen;
