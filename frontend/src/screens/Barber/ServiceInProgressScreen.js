
import React, { useState, useEffect } from 'react';
import {
    View,
    Text,
    Image,
    TouchableOpacity,
    StyleSheet,
    StatusBar,
    ScrollView,
    ActivityIndicator,
    Alert,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import Colors from '../../constants/Colors';
import useBarberAction from '../../hooks/useBarberAction';
import { actionError, atSalon, barberDetail } from '../../services/appointmentActions';
import formatDuration from '../../utils/formatDuration';
import { serverNow } from '../../utils/serverClock';
import { t } from '../../utils/barberText';

export default function ServiceInProgressScreen({ route, navigation }) {
    const { booking } = route.params;
    const id = booking._id || booking.bookingId;
    const { run, working: isBusy, owner, current } = useBarberAction(id);
    const [detail, setDetail] = useState(null);
    const [problem, setProblem] = useState('');
    const [reload, setReload] = useState(0);
    const [now, setNow] = useState(serverNow());
    const [customerPresent, setCustomerPresent] = useState(false);
    const serviceStarted = detail?.status === 'IN_PROGRESS';
    const tooEarly = !(atSalon(detail?.date, detail?.startTime) <= now);
    const locked = isBusy || (serviceStarted
        ? !(Number.isFinite(detail.remainingAmount) && detail.remainingAmount >= 0)
        : detail?.status !== 'CONFIRMED' || tooEarly || !customerPresent);

    useEffect(() => {
        let active = true;
        setDetail(null);
        setProblem('');
        setCustomerPresent(false);
        barberDetail(id, owner).then(row => {
            if (active) setDetail(row);
        }).catch(error => {
            if (active) setProblem(actionError(error));
        });
        const timer = setInterval(() => setNow(serverNow()), 1000);
        return () => { active = false; clearInterval(timer); };
    }, [id, owner, reload]);

    const handleStart = () => {
        if (locked) return;
        run('START', customerPresent, result => {
            setDetail({ ...detail, ...result });
            Alert.alert(t('Service started'), result.message);
        });
    };

    const handleComplete = () => {
        if (locked) return;
        const amount = detail.remainingAmount;
        const finish = paid => {
            if (!current()) return;
            run('COMPLETE', { paid, amount }, result => {
                setDetail(result);
                Alert.alert(t('Service completed'), result.message);
                navigation.goBack();
            });
        };
        Alert.alert(t('Did the customer pay PKR {amount}?', { amount }),
            t('Confirm the remaining balance paid at the salon. Unpaid visits earn no loyalty points.'), [
                { text: t('Back'), style: 'cancel' },
                { text: t('No, unpaid'), onPress: () => finish(false) },
                { text: t('Yes, paid'), onPress: () => finish(true) },
            ]);
    };

    const services =
        booking.services
            ?.map((s) => s.name || s.serviceId?.name)
            .filter(Boolean)
            .join(', ') ||
        booking.service?.name ||
        'Service';

    const customer = detail?.customer || booking.customer || {};
    const formatTime = (time) => {
        if (!time) return 'Not available';

        // Handle 24-hour time strings such as "14:30" or "14:30:00"
        if (/^\d{2}:\d{2}(:\d{2})?$/.test(time)) {
            const [hours, minutes] = time.split(':');
            const hour = Number(hours);
            const period = hour >= 12 ? 'PM' : 'AM';
            const formattedHour = hour % 12 || 12;

            return `${String(formattedHour).padStart(2, '0')}:${minutes} ${period}`;
        }

        // Handle ISO date strings
        const date = new Date(time);

        if (Number.isNaN(date.getTime())) return 'Not available';

        return date.toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: true,
        });
    };
    return (
        <SafeAreaView style={styles.safeArea}>
            <StatusBar
                barStyle="light-content"
                backgroundColor={Colors.primary}
            />

            <View style={styles.header}>
                <TouchableOpacity onPress={() => navigation.goBack()}>
                    <Ionicons
                        name="arrow-back"
                        size={24}
                        color={Colors.white}
                    />
                </TouchableOpacity>

                <Text style={styles.headerTitle}>{t('Service Details')}</Text>

                <View style={{ width: 24 }} />
            </View>

            <ScrollView contentContainerStyle={styles.content}>
                {/* Service Status */}
                <View style={styles.statusCard}>
                    <Ionicons
                        name={serviceStarted ? 'cut-outline' : 'person-outline'}
                        size={30}
                        color={Colors.accent}
                    />

                    <Text style={styles.statusTitle}>
                        {!detail ? t('Checking service') : detail.status !== 'CONFIRMED' && !serviceStarted
                            ? detail.status.replace(/_/g, ' ') : serviceStarted
                            ? t('Service in Progress')
                            : t('Ready to Start?')}
                    </Text>

                    <Text style={styles.statusSubtitle}>
                        {!detail || (detail.status !== 'CONFIRMED' && !serviceStarted) ? t('Check the current appointment status below.') : serviceStarted
                            ? t('Complete the service when you are finished.')
                            : t('Confirm that the customer is physically present before starting.')}
                    </Text>
                </View>

                {/* Customer and Booking Details */}
                <View style={styles.card}>
                    <Text style={styles.sectionTitle}>{t('Customer Details')}</Text>

                    <View style={styles.customerRow}>
                        {customer.profilePhoto ? (
                            <Image
                                source={{ uri: customer.profilePhoto }}
                                style={styles.avatar}
                            />
                        ) : (
                            <View
                                style={[
                                    styles.avatar,
                                    styles.avatarFallback,
                                ]}
                            >
                                <Ionicons
                                    name="person"
                                    size={24}
                                    color={Colors.textMuted}
                                />
                            </View>
                        )}

                        <View style={{ flex: 1 }}>
                            <Text style={styles.customerName}>
                                {customer.name || 'Customer'}
                            </Text>

                            <Text style={styles.muted}>{t('Customer')}</Text>
                        </View>
                    </View>

                    <View style={styles.divider} />

                    <Text style={styles.sectionTitle}>{t('Booking Details')}</Text>

                    <DetailRow label="Service" value={services} />

                    <DetailRow
                        label="Booking reference"
                        value={String(id).slice(-8)}
                    />

                    <DetailRow
                        label="Time"
                        value={formatTime(detail?.startTime || booking.startTime)}
                    />

                    <DetailRow
                        label="Duration"
                        value={formatDuration(booking.durationMinutes || 30)}
                    />

                    <DetailRow
                        label="Total Amount"
                        value={`PKR ${booking.price ?? booking.totalAmount ?? 0}`}
                    />
                </View>

                <TouchableOpacity disabled={isBusy} onPress={() => setReload(r => r + 1)}>
                    <Text style={{ marginVertical: 12 }}>
                        {problem || (!detail ? t('Checking appointment...') : serviceStarted
                            ? Number.isFinite(detail.remainingAmount) ? t('Balance: PKR {amount}', { amount: detail.remainingAmount }) : t('Balance unavailable')
                            : detail.status !== 'CONFIRMED' ? t('Status: {status}', { status: detail.status })
                            : tooEarly ? t('Start available at {time}', { time: detail.date + ' ' + detail.startTime + ' PKT' })
                            : customerPresent ? t('Ready to start') : t('Tick the box below to confirm the customer is here.'))}
                        {'  -  ' + t('Refresh')}
                    </Text>
                </TouchableOpacity>
                {detail?.status === 'CONFIRMED' && (
                    <TouchableOpacity
                        style={styles.confirmationRow}
                        onPress={() =>
                            setCustomerPresent((prev) => !prev)
                        }
                        activeOpacity={0.8}
                        disabled={isBusy}
                    >
                        <Ionicons
                            name={
                                customerPresent
                                    ? 'checkbox'
                                    : 'square-outline'
                            }
                            size={23}
                            color={
                                customerPresent
                                    ? Colors.accent
                                    : Colors.textMuted
                            }
                        />

                        <Text style={styles.confirmationText}>
                            {t('I confirm that the customer is present.')}
                        </Text>
                    </TouchableOpacity>
                )}

                {/* Action Button */}
                <TouchableOpacity
                    style={[
                        styles.completeButton,
                        locked &&
                        styles.disabled,
                    ]}
                    onPress={
                        serviceStarted
                            ? handleComplete
                            : handleStart
                    }
                    disabled={locked}
                >
                    {isBusy ? (
                        <ActivityIndicator color={Colors.primary} />
                    ) : (
                        <>
                            <Ionicons
                                name={
                                    serviceStarted
                                        ? 'checkmark-done'
                                        : 'play'
                                }
                                size={19}
                                color={Colors.primary}
                            />

                            <Text style={styles.completeButtonText}>
                                {serviceStarted
                                    ? t('Complete Booking')
                                    : t('Start Service')}
                            </Text>
                        </>
                    )}
                </TouchableOpacity>
            </ScrollView>
        </SafeAreaView>
    );
}

function DetailRow({ label, value }) {
    return (
        <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>{t(label)}</Text>
            <Text style={styles.detailValue}>{String(value)}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    safeArea: {
        flex: 1,
        backgroundColor: Colors.background,
    },
    header: {
        height: 56,
        paddingHorizontal: 18,
        backgroundColor: Colors.primary,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    headerTitle: {
        color: Colors.white,
        fontSize: 17,
        fontWeight: '700',
    },
    content: {
        padding: 16,
        paddingBottom: 30,
    },
    statusCard: {
        backgroundColor: Colors.surface,
        borderRadius: 16,
        padding: 22,
        alignItems: 'center',
        marginBottom: 16,
        borderWidth: 1,
        borderColor: Colors.border,
    },
    statusTitle: {
        color: Colors.text,
        fontSize: 20,
        fontWeight: '700',
        marginTop: 12,
    },
    statusSubtitle: {
        color: Colors.textSecondary,
        fontSize: 12,
        marginTop: 5,
        textAlign: 'center',
    },
    card: {
        backgroundColor: Colors.surface,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: Colors.border,
        padding: 16,
    },
    sectionTitle: {
        color: Colors.text,
        fontSize: 16,
        fontWeight: '700',
        marginBottom: 14,
    },
    customerRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        marginBottom: 8,
    },
    avatar: {
        width: 48,
        height: 48,
        borderRadius: 24,
    },
    avatarFallback: {
        backgroundColor: Colors.surfaceSecondary,
        alignItems: 'center',
        justifyContent: 'center',
    },
    customerName: {
        color: Colors.text,
        fontSize: 15,
        fontWeight: '700',
    },
    muted: {
        color: Colors.textSecondary,
        fontSize: 12,
        marginTop: 3,
    },
    divider: {
        height: 1,
        backgroundColor: Colors.border,
        marginVertical: 16,
    },
    detailRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingVertical: 10,
        borderBottomWidth: 1,
        borderBottomColor: Colors.border,
        gap: 12,
    },
    detailLabel: {
        color: Colors.textSecondary,
        fontSize: 13,
    },
    detailValue: {
        color: Colors.text,
        fontSize: 13,
        fontWeight: '600',
        flexShrink: 1,
        textAlign: 'right',
    },
    confirmationRow: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.surface,
        borderWidth: 1,
        borderColor: Colors.border,
        borderRadius: 13,
        padding: 15,
        marginTop: 16,
        gap: 10,
    },
    confirmationText: {
        color: Colors.text,
        fontSize: 13,
        fontWeight: '600',
        flex: 1,
    },
    completeButton: {
        backgroundColor: Colors.accent,
        borderRadius: 13,
        paddingVertical: 16,
        marginTop: 20,
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        gap: 8,
    },
    completeButtonText: {
        color: Colors.primary,
        fontSize: 15,
        fontWeight: '800',
    },
    disabled: {
        opacity: 0.6,
    },
});
