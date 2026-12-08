
import React, { useEffect, useState } from 'react';
import {
    View,
    Text,
    TextInput,
    ScrollView,
    StyleSheet,
    TouchableOpacity,
    ActivityIndicator,
    Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';

import Colors from '../../../constants/Colors';
import useAuthStore from '../../../store/useAuthStore';
import bookingService from '../../../services/bookingService';

const PaymentScreen = () => {
    const navigation = useNavigation();
    const route = useRoute();

    const token = useAuthStore((state) => state.token);

    const booking = route.params?.booking;
    const bookingId = booking?._id || booking?.bookingId;
    const holdExpiresAt = booking?.holdExpiresAt;

    const [cardholder, setCardholder] = useState('');
    const [cardNumber, setCardNumber] = useState('');
    const [expiry, setExpiry] = useState('');
    const [cvv, setCvv] = useState('');

    const [paying, setPaying] = useState(false);
    const [remainingSeconds, setRemainingSeconds] = useState(null);

    const totalAmount = Number(booking?.totalAmount || 0);
    const depositAmount = Number(booking?.depositAmount || 0);
    const remainingAmount = totalAmount - depositAmount;

    const services = booking?.services || [];

    // ==========================================
    // PAYMENT COUNTDOWN
    // ==========================================
    useEffect(() => {
        if (!holdExpiresAt) {
            setRemainingSeconds(null);
            return;
        }

        const updateCountdown = () => {
            const difference =
                new Date(holdExpiresAt).getTime() - Date.now();

            const seconds = Math.max(0, Math.ceil(difference / 1000));

            setRemainingSeconds(seconds);
        };

        updateCountdown();

        const interval = setInterval(updateCountdown, 1000);

        return () => clearInterval(interval);
    }, [holdExpiresAt]);

    const formatCountdown = (seconds) => {
        const minutes = Math.floor(seconds / 60);
        const remaining = seconds % 60;

        return `${String(minutes).padStart(2, '0')}:${String(remaining).padStart(2, '0')}`;
    };

    const paymentExpired = remainingSeconds !== null &&
        remainingSeconds <= 0;

    const formatDate = (date) => {
        if (!date) return 'Date unavailable';

        const parsed = new Date(
            `${String(date).slice(0, 10)}T00:00:00`
        );

        if (Number.isNaN(parsed.getTime())) {
            return 'Date unavailable';
        }

        return parsed.toLocaleDateString('en-PK', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
        });
    };

    const formatTime = (time) => {
        if (!time) return '';

        const [hour, minute] = time.split(':').map(Number);

        if (
            Number.isNaN(hour) ||
            Number.isNaN(minute) ||
            hour < 0 ||
            hour > 23 ||
            minute < 0 ||
            minute > 59
        ) {
            return '';
        }

        const period = hour >= 12 ? 'PM' : 'AM';

        return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${period}`;
    };

    // ==========================================
    // VALIDATION
    // ==========================================
    const validatePayment = () => {
        if (!/^[a-zA-Z ]+$/.test(cardholder.trim())) {
            Alert.alert(
                'Invalid Name',
                'Enter a valid cardholder name using letters only.'
            );
            return false;
        }

        if (cardNumber.replace(/\s/g, '').length !== 16) {
            Alert.alert(
                'Invalid Card',
                'Enter a valid 16-digit demo card number.'
            );
            return false;
        }

        if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry)) {
            Alert.alert(
                'Invalid Expiry',
                'Enter expiry in MM/YY format.'
            );
            return false;
        }

        const [month, year] = expiry.split('/').map(Number);

        const expiryDate = new Date(2000 + year, month);

        const currentMonth = new Date(
            new Date().getFullYear(),
            new Date().getMonth()
        );

        if (expiryDate <= currentMonth) {
            Alert.alert(
                'Expired Card',
                'Please enter a valid future expiry date.'
            );
            return false;
        }

        if (!/^\d{3,4}$/.test(cvv)) {
            Alert.alert(
                'Invalid CVV',
                'Enter a valid demo CVV.'
            );
            return false;
        }

        return true;
    };

    // ==========================================
    // PAYMENT
    // ==========================================
    const handlePayment = async () => {
        if (!bookingId || !token) {
            Alert.alert(
                'Error',
                'Booking or authentication information is missing.'
            );
            return;
        }

        const status = String(
            booking.status || booking.statusId?.name || ''
        ).toUpperCase();

        if (status !== 'PENDING_CUSTOMER') {
            Alert.alert(
                'Payment Unavailable',
                'Your booking is not waiting for payment. Please refresh your bookings.'
            );
            return;
        }

        if (paymentExpired) {
            Alert.alert(
                'Payment Time Expired',
                'Your payment time has expired. Please return to your bookings and check the latest status.'
            );
            return;
        }

        if (!validatePayment()) return;

        setPaying(true);

        try {
            const response = await bookingService.payForBooking(
                bookingId,
                token
            );

            if (!response?.success) {
                throw new Error(
                    response?.message || 'Payment failed.'
                );
            }

            const appointmentCode = response?.data?.appointmentCode;

            // Do not retain demo card details.
            setCardholder('');
            setCardNumber('');
            setExpiry('');
            setCvv('');

            navigation.replace('BookingConfirmation', {
                bookingId,
                appointmentCode,
                booking,
            });

        } catch (error) {
            Alert.alert(
                'Payment Failed',
                error.response?.data?.message ||
                error.message ||
                'Unable to complete payment. Please try again.'
            );
        } finally {
            setPaying(false);
        }
    };

    // ==========================================
    // INPUT HANDLERS
    // ==========================================
    const handleCardNumber = (value) => {
        const digits = value.replace(/\D/g, '').slice(0, 16);

        setCardNumber(
            digits.replace(/(.{4})/g, '$1 ').trim()
        );
    };

    const handleExpiry = (value) => {
        const digits = value.replace(/\D/g, '').slice(0, 4);

        setExpiry(
            digits.length > 2
                ? `${digits.slice(0, 2)}/${digits.slice(2)}`
                : digits
        );
    };

    // ==========================================
    // BOOKING UNAVAILABLE
    // ==========================================
    if (!bookingId) {
        return (
            <SafeAreaView style={styles.container}>
                <View style={styles.center}>
                    <Text style={styles.heading}>
                        Booking unavailable
                    </Text>

                    <Text style={styles.subtitle}>
                        Please return and select your booking again.
                    </Text>

                    <TouchableOpacity
                        style={styles.payButton}
                        onPress={() => navigation.goBack()}
                    >
                        <Text style={styles.payButtonText}>
                            Go Back
                        </Text>
                    </TouchableOpacity>
                </View>
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView style={styles.container} edges={['top']}>
            {/* HEADER */}
            <View style={styles.header}>
                <TouchableOpacity onPress={() => navigation.goBack()}>
                    <Ionicons
                        name="arrow-back"
                        size={23}
                        color={Colors.primary}
                    />
                </TouchableOpacity>

                <Text style={styles.headerTitle}>Payment</Text>

                <View style={{ width: 23 }} />
            </View>

            <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.content}
            >
                <Text style={styles.eyebrow}>
                    SECURE CHECKOUT
                </Text>

                <Text style={styles.heading}>
                    Complete Payment
                </Text>

                <Text style={styles.subtitle}>
                    Pay your deposit to confirm your appointment.
                </Text>

                {/* PAYMENT COUNTDOWN */}
                <View style={[
                    styles.timerCard,
                    paymentExpired && styles.expiredTimerCard,
                ]}>
                    <View style={styles.timerIcon}>
                        <Ionicons
                            name="time-outline"
                            size={22}
                            color={paymentExpired ? '#D9534F' : Colors.secondary}
                        />
                    </View>

                    <View style={styles.timerInfo}>
                        <Text style={styles.timerTitle}>
                            {paymentExpired
                                ? 'Payment time expired'
                                : 'Complete payment before'}
                        </Text>

                        <Text style={styles.timerSubtitle}>
                            {paymentExpired
                                ? 'Your payment deadline has passed.'
                                : 'Your booking is temporarily reserved.'}
                        </Text>
                    </View>

                    <Text style={[
                        styles.timerValue,
                        paymentExpired && styles.expiredTimerValue,
                    ]}>
                        {remainingSeconds === null
                            ? '--:--'
                            : formatCountdown(remainingSeconds)}
                    </Text>
                </View>

                {/* BOOKING SUMMARY */}
                <View style={styles.card}>
                    <Text style={styles.sectionTitle}>
                        BOOKING SUMMARY
                    </Text>

                    {services.map((service, index) => (
                        <View
                            key={service.serviceId || index}
                            style={styles.serviceRow}
                        >
                            <View style={{ flex: 1 }}>
                                <Text style={styles.serviceName}>
                                    {service.name || 'Service'}
                                </Text>

                                <Text style={styles.serviceDuration}>
                                    {service.durationMinutes || 0} minutes
                                </Text>
                            </View>

                            <Text style={styles.servicePrice}>
                                Rs. {service.price || 0}
                            </Text>
                        </View>
                    ))}

                    <View style={styles.divider} />

                    <View style={styles.detailRow}>
                        <Ionicons
                            name="calendar-outline"
                            size={17}
                            color={Colors.secondary}
                        />

                        <Text style={styles.detailText}>
                            {formatDate(booking.date || booking.bookingDate)}
                        </Text>
                    </View>

                    <View style={styles.detailRow}>
                        <Ionicons
                            name="time-outline"
                            size={17}
                            color={Colors.secondary}
                        />

                        <Text style={styles.detailText}>
                            {formatTime(booking.startTime)}
                        </Text>
                    </View>
                </View>

                {/* PAYMENT BREAKDOWN */}
                <View style={styles.card}>
                    <Text style={styles.sectionTitle}>
                        PAYMENT BREAKDOWN
                    </Text>

                    <View style={styles.amountRow}>
                        <Text style={styles.amountLabel}>
                            Total amount
                        </Text>

                        <Text style={styles.amountValue}>
                            Rs. {totalAmount}
                        </Text>
                    </View>

                    <View style={styles.amountRow}>
                        <Text style={styles.amountLabel}>
                            Deposit (30%)
                        </Text>

                        <Text style={styles.depositAmount}>
                            Rs. {depositAmount}
                        </Text>
                    </View>

                    <View style={styles.amountRow}>
                        <Text style={styles.amountLabel}>
                            Remaining balance
                        </Text>

                        <Text style={styles.amountValue}>
                            Rs. {remainingAmount}
                        </Text>
                    </View>
                </View>

                {/* DEMO PAYMENT FORM */}
                <View style={styles.card}>
                    <View style={styles.paymentTitleRow}>
                        <Text style={styles.sectionTitle}>
                            DEMO CARD DETAILS
                        </Text>

                        <Ionicons
                            name="card-outline"
                            size={21}
                            color={Colors.secondary}
                        />
                    </View>

                    <Text style={styles.inputLabel}>
                        Cardholder Name
                    </Text>

                    <TextInput
                        style={styles.input}
                        placeholder="Enter cardholder name"
                        placeholderTextColor={Colors.textMuted}
                        value={cardholder}
                        onChangeText={setCardholder}
                        autoCapitalize="words"
                    />

                    <Text style={styles.inputLabel}>
                        Card Number
                    </Text>

                    <TextInput
                        style={styles.input}
                        placeholder="0000 0000 0000 0000"
                        placeholderTextColor={Colors.textMuted}
                        value={cardNumber}
                        onChangeText={handleCardNumber}
                        keyboardType="number-pad"
                        maxLength={19}
                    />

                    <View style={styles.inputRow}>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.inputLabel}>
                                Expiry Date
                            </Text>

                            <TextInput
                                style={styles.input}
                                placeholder="MM/YY"
                                placeholderTextColor={Colors.textMuted}
                                value={expiry}
                                onChangeText={handleExpiry}
                                keyboardType="number-pad"
                                maxLength={5}
                            />
                        </View>

                        <View style={{ flex: 1 }}>
                            <Text style={styles.inputLabel}>
                                CVV
                            </Text>

                            <TextInput
                                style={styles.input}
                                placeholder="123"
                                placeholderTextColor={Colors.textMuted}
                                value={cvv}
                                onChangeText={(value) =>
                                    setCvv(
                                        value.replace(/\D/g, '').slice(0, 4)
                                    )
                                }
                                keyboardType="number-pad"
                                secureTextEntry
                                maxLength={4}
                            />
                        </View>
                    </View>

                    <View style={styles.demoNotice}>
                        <Ionicons
                            name="information-circle-outline"
                            size={17}
                            color={Colors.secondary}
                        />

                        <Text style={styles.demoNoticeText}>
                            Demo payment only. No real card transaction will occur.
                        </Text>
                    </View>
                </View>

                {/* PAY BUTTON */}
                <TouchableOpacity
                    style={[
                        styles.payButton,
                        (paying || paymentExpired) && styles.disabledButton,
                    ]}
                    onPress={handlePayment}
                    disabled={paying || paymentExpired}
                >
                    {paying ? (
                        <ActivityIndicator color={Colors.white} />
                    ) : (
                        <>
                            <Text style={styles.payButtonText}>
                                {paymentExpired
                                    ? 'Payment Expired'
                                    : `Pay Rs. ${depositAmount}`}
                            </Text>

                            <Ionicons
                                name="arrow-forward"
                                size={19}
                                color={Colors.white}
                            />
                        </>
                    )}
                </TouchableOpacity>

                {paymentExpired && (
                    <TouchableOpacity
                        style={styles.backButton}
                        onPress={() => navigation.goBack()}
                    >
                        <Text style={styles.backButtonText}>
                            Return to Bookings
                        </Text>
                    </TouchableOpacity>
                )}

                <Text style={styles.footerText}>
                    Your appointment will be confirmed after successful payment.
                </Text>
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
        height: 55,
        paddingHorizontal: 22,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderBottomWidth: 1,
        borderBottomColor: Colors.border,
    },

    headerTitle: {
        fontSize: 16,
        fontWeight: '700',
        color: Colors.primary,
    },

    content: {
        padding: 22,
        paddingBottom: 35,
    },

    eyebrow: {
        fontSize: 10,
        fontWeight: '700',
        letterSpacing: 1.8,
        color: Colors.secondary,
        marginBottom: 8,
    },

    heading: {
        fontSize: 26,
        fontWeight: '700',
        color: Colors.primary,
    },

    subtitle: {
        fontSize: 13,
        color: Colors.textSecondary,
        marginTop: 7,
        marginBottom: 22,
        lineHeight: 19,
    },

    timerCard: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.surface,
        borderRadius: 13,
        padding: 14,
        borderWidth: 1,
        borderColor: Colors.border,
        marginBottom: 15,
    },

    expiredTimerCard: {
        borderColor: '#D9534F',
    },

    timerIcon: {
        width: 38,
        height: 38,
        borderRadius: 10,
        backgroundColor: Colors.background,
        justifyContent: 'center',
        alignItems: 'center',
    },

    timerInfo: {
        flex: 1,
        marginLeft: 11,
    },

    timerTitle: {
        fontSize: 12,
        fontWeight: '700',
        color: Colors.primary,
    },

    timerSubtitle: {
        fontSize: 10,
        color: Colors.textMuted,
        marginTop: 4,
    },

    timerValue: {
        fontSize: 20,
        fontWeight: '800',
        color: Colors.secondary,
        fontVariant: ['tabular-nums'],
    },

    expiredTimerValue: {
        color: '#D9534F',
    },

    card: {
        backgroundColor: Colors.surface,
        borderRadius: 15,
        padding: 16,
        borderWidth: 1,
        borderColor: Colors.border,
        marginBottom: 15,
    },

    sectionTitle: {
        fontSize: 10,
        letterSpacing: 1.2,
        fontWeight: '700',
        color: Colors.textMuted,
        marginBottom: 16,
    },

    serviceRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        marginBottom: 13,
    },

    serviceName: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.primary,
    },

    serviceDuration: {
        fontSize: 11,
        color: Colors.textMuted,
        marginTop: 4,
    },

    servicePrice: {
        fontSize: 13,
        fontWeight: '600',
        color: Colors.primary,
    },

    divider: {
        height: 1,
        backgroundColor: Colors.border,
        marginVertical: 12,
    },

    detailRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 10,
    },

    detailText: {
        fontSize: 12,
        color: Colors.textSecondary,
        marginLeft: 9,
    },

    amountRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 14,
    },

    amountLabel: {
        fontSize: 12,
        color: Colors.textSecondary,
    },

    amountValue: {
        fontSize: 13,
        fontWeight: '600',
        color: Colors.primary,
    },

    depositAmount: {
        fontSize: 17,
        fontWeight: '700',
        color: Colors.secondary,
    },

    paymentTitleRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
    },

    inputLabel: {
        fontSize: 12,
        fontWeight: '600',
        color: Colors.primary,
        marginBottom: 8,
        marginTop: 13,
    },

    input: {
        height: 48,
        backgroundColor: Colors.background,
        borderWidth: 1,
        borderColor: Colors.border,
        borderRadius: 9,
        paddingHorizontal: 12,
        fontSize: 13,
        color: Colors.primary,
    },

    inputRow: {
        flexDirection: 'row',
        gap: 12,
    },

    demoNotice: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.surfaceSecondary,
        padding: 11,
        borderRadius: 9,
        marginTop: 18,
    },

    demoNoticeText: {
        flex: 1,
        fontSize: 10,
        color: Colors.textSecondary,
        marginLeft: 8,
        lineHeight: 16,
    },

    payButton: {
        height: 53,
        backgroundColor: Colors.primary,
        borderRadius: 11,
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        gap: 10,
        marginTop: 5,
    },

    payButtonText: {
        fontSize: 14,
        fontWeight: '700',
        color: Colors.white,
    },

    disabledButton: {
        opacity: 0.6,
    },

    backButton: {
        alignItems: 'center',
        paddingVertical: 14,
        marginTop: 8,
    },

    backButtonText: {
        fontSize: 13,
        fontWeight: '600',
        color: Colors.secondary,
    },

    footerText: {
        fontSize: 11,
        color: Colors.textMuted,
        textAlign: 'center',
        marginTop: 14,
        lineHeight: 17,
    },

    center: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: 25,
    },
});

export default PaymentScreen;
