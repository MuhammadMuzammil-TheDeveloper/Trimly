import { ui } from '../../../theme/luxury';

import React from 'react';
import {
    View, ScrollView,
    Text,
    StyleSheet,
    TouchableOpacity,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';

import Colors from '../../../constants/Colors';

const BookingConfirmationScreen = () => {
    const navigation = useNavigation();
    const route = useRoute();

    const { appointmentCode } = route.params || {};

    const handleViewBookings = () => {
        navigation.reset({
            index: 0,
            routes: [
                {
                    name: 'Customer',
                    state: {
                        routes: [{ name: 'CustomerTabs', state: { routes: [{ name: 'Bookings' }] } }],
                    },
                },
            ],
        });
    };

    return (
        <SafeAreaView style={styles.container}>
            <ScrollView contentContainerStyle={styles.content}>
                <View style={styles.successIcon}>
                    <Ionicons
                        name="checkmark"
                        size={48}
                        color={ui.c.onSuccess}
                    />
                </View>

                <Text style={styles.heading}>
                    Booking confirmed
                </Text>

                <Text style={styles.subtitle}>
                    Your deposit is paid. Show this code at the salon.
                </Text>

                <View style={styles.codeCard}>
                    <Text style={styles.codeLabel}>
                        APPOINTMENT CODE
                    </Text>

                    <Text style={styles.code}>
                        {appointmentCode || 'Not available'}
                    </Text>

                    <Text style={styles.codeHint}>
                        Keep this code for your appointment.
                    </Text>
                </View>

                <TouchableOpacity
                    accessibilityRole="button" style={styles.button}
                    onPress={handleViewBookings}
                >
                    <Text style={styles.buttonText}>
                        View My Bookings
                    </Text>

                    <Ionicons
                        name="arrow-forward"
                        size={18}
                        color={Colors.white}
                    />
                </TouchableOpacity>
            </ScrollView>
        </SafeAreaView>
    );
};

const styles = StyleSheet.create({
    container: { flex: 1, ...ui.canvas },

    content: { flexGrow: 1, ...ui.center, padding: 24 },

    successIcon: {
      ...ui.center,
      backgroundColor: ui.c.success,
      width: 80,
      height: 80,
      borderRadius: 40,
      marginBottom: 18,
    },

    heading: { color: Colors.primary, textAlign: 'center', ...ui.type.title },

    subtitle: { color: Colors.textSecondary, textAlign: 'center', marginTop: 12, marginBottom: 30, ...ui.type.body },

    codeCard: { width: '100%', padding: 22, alignItems: 'center', marginBottom: 25, ...ui.ticket },

    codeLabel: ui.kicker,

    code: { ...ui.heading, letterSpacing: 2, marginTop: 12 },

    codeHint: { marginTop: 9, ...ui.muted },

    button: { width: '100%', flexDirection: 'row', gap: 10, ...ui.action },

    buttonText: ui.actionText,
});

export default BookingConfirmationScreen;
