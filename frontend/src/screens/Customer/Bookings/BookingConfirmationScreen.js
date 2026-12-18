
import React from 'react';
import {
    View,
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
            <View style={styles.content}>
                <View style={styles.successIcon}>
                    <Ionicons
                        name="checkmark"
                        size={48}
                        color={Colors.background}
                    />
                </View>

                <Text style={styles.heading}>
                    Booking Confirmed!
                </Text>

                <Text style={styles.subtitle}>
                    Your deposit has been paid successfully.
                    Your appointment is now confirmed.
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
                    style={styles.button}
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
            </View>
        </SafeAreaView>
    );
};

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: Colors.background,
    },

    content: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: 25,
    },

    successIcon: {
        width: 90,
        height: 90,
        borderRadius: 45,
        backgroundColor: Colors.secondary,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 25,
    },

    heading: {
        fontSize: 25,
        fontWeight: '700',
        color: Colors.primary,
        textAlign: 'center',
    },

    subtitle: {
        fontSize: 13,
        color: Colors.textSecondary,
        textAlign: 'center',
        lineHeight: 21,
        marginTop: 12,
        marginBottom: 30,
    },

    codeCard: {
        width: '100%',
        backgroundColor: Colors.surface,
        borderWidth: 1,
        borderColor: Colors.border,
        borderRadius: 15,
        padding: 22,
        alignItems: 'center',
        marginBottom: 25,
    },

    codeLabel: {
        fontSize: 10,
        fontWeight: '700',
        letterSpacing: 1.5,
        color: Colors.textMuted,
    },

    code: {
        fontSize: 21,
        fontWeight: '800',
        color: Colors.secondary,
        marginTop: 12,
    },

    codeHint: {
        fontSize: 11,
        color: Colors.textMuted,
        marginTop: 9,
    },

    button: {
        width: '100%',
        height: 53,
        backgroundColor: Colors.primary,
        borderRadius: 11,
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        gap: 10,
    },

    buttonText: {
        fontSize: 14,
        fontWeight: '700',
        color: Colors.white,
    },
});

export default BookingConfirmationScreen;
