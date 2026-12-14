import React, { useEffect, useRef, useState } from 'react';
import {
    View,
    Text,
    TextInput,
    TouchableOpacity,
    FlatList,
    StyleSheet,
    KeyboardAvoidingView,
    Platform,
    ActivityIndicator,
    StatusBar,
    Modal,
    Image,
    ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { getBarberSocket } from '../../../services/barberSocket';
import useChatStore from '../../../store/useChatStore';
import useAuthStore from '../../../store/useAuthStore';
import Colors from '../../../constants/Colors';

const formatPKR = (amount) =>
    `PKR ${Number(amount || 0).toLocaleString('en-PK')}`;

const formatDate = (date) =>
    date
        ? new Date(date).toLocaleDateString('en-GB', {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            year: 'numeric',
        })
        : '';

const DetailRow = ({ label, value }) => (
    <View style={styles.detailRow}>
        <Text style={styles.detailLabel}>{label}</Text>
        <Text style={styles.detailValue}>{value || '-'}</Text>
    </View>
);

const ChatScreen = ({ route, navigation }) => {
    const { bookingId } = route.params;

    const flatListRef = useRef(null);
    const [messageText, setMessageText] = useState('');
    const [detailsVisible, setDetailsVisible] = useState(false);

    const user = useAuthStore((state) => state.user);
    const currentUserId = user?._id || user?.id;

    const {
        conversations,
        messages,
        chatLoading,
        sendingMessage,
        chatError,
        chatAccess,
        accessLoading,
        bookingDetails,
        bookingDetailsLoading,
        bookingDetailsError,
        fetchMessages,
        fetchMyConversations,
        checkChatAccess,
        fetchBookingDetails,
        clearActiveChat,
        sendMessage,
        addMessage,
        markAsRead,
    } = useChatStore();

    const accessDenied = chatAccess && !chatAccess.canChat;

    const ACCESS_DENIED_MESSAGES = {
        NOT_CONFIRMED: 'Chat is only available for confirmed bookings.',
        NOT_PARTICIPANT: 'You are not a participant of this booking.',
        BOOKING_NOT_FOUND: 'This booking could not be found.',
    };

    // Find the other participant from the conversations list
    const conversation = conversations.find(
        (item) => String(item.bookingId?._id || item.bookingId) === String(bookingId)
    );

    const conversationParticipant = conversation?.participants?.find(
        (participant) =>
            String(participant._id || participant) !== String(currentUserId)
    );

    // Booking details are the most reliable source for the other person
    const detailsParticipant =
        bookingDetails &&
            String(bookingDetails.bookingId) === String(bookingId)
            ? String(bookingDetails.customer?._id) === String(currentUserId)
                ? bookingDetails.barber
                : bookingDetails.customer
            : null;

    const otherParticipant = detailsParticipant || conversationParticipant;
    const otherRole = detailsParticipant
        ? detailsParticipant === bookingDetails.barber
            ? 'Barber'
            : 'Customer'
        : null;

    // SOCKET.IO REAL-TIME MESSAGING
    useEffect(() => {
        const socket = getBarberSocket();

        if (!socket) {
            console.log('Socket is not initialized');
            return;
        }

        console.log('Socket available:', !!socket);
        console.log('Socket connected:', socket.connected);
        console.log('Socket ID:', socket.id);

        const joinChatRoom = () => {
            console.log('Joining booking room:', bookingId);

            socket.emit('join_booking_chat', { bookingId }, (response) => {
                console.log('Join room response:', response);
            });
        };

        const handleReceiveMessage = (payload) => {
            if (String(payload.bookingId) !== String(bookingId)) {
                return;
            }

            addMessage(bookingId, payload.message);

            const senderId =
                payload.message.senderId?._id ||
                payload.message.senderId;

            // Mark incoming messages as read
            if (String(senderId) !== String(currentUserId)) {
                markAsRead(bookingId);
            }
        };

        socket.on('receive_message', handleReceiveMessage);

        if (socket.connected) {
            joinChatRoom();
        }

        socket.on('connect', joinChatRoom);

        return () => {
            socket.off('receive_message', handleReceiveMessage);
            socket.off('connect', joinChatRoom);

            if (socket.connected) {
                socket.emit('leave_booking_chat', { bookingId });
            }
        };
    }, [bookingId, addMessage, markAsRead, currentUserId]);

    useEffect(() => {
        const loadChat = async () => {
            const access = await checkChatAccess(bookingId);

            // Chat is not allowed for this booking
            if (!access?.success || !access.data?.canChat) return;

            fetchBookingDetails(bookingId);

            if (!conversations.length) {
                await fetchMyConversations();
            }

            await fetchMessages(bookingId);
            await markAsRead(bookingId);
        };

        loadChat();

        return () => {
            clearActiveChat();
        };
    }, [bookingId]);

    const handleSendMessage = async () => {
        const text = messageText.trim();

        if (!text || sendingMessage) return;

        setMessageText('');

        const result = await sendMessage(bookingId, { text });

        if (result?.success === false) {
            setMessageText(text);
        }
    };

    const getSenderId = (message) => {
        return message.senderId?._id || message.senderId;
    };

    const formatTime = (date) => {
        if (!date) return '';

        return new Date(date).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
        });
    };

    const renderMessage = ({ item }) => {
        const isMyMessage =
            String(getSenderId(item)) === String(currentUserId);

        return (
            <View
                style={[
                    styles.messageRow,
                    isMyMessage ? styles.myMessageRow : styles.otherMessageRow,
                ]}
            >
                <View
                    style={[
                        styles.messageBubble,
                        isMyMessage ? styles.myMessage : styles.otherMessage,
                    ]}
                >
                    <Text
                        style={[
                            styles.messageText,
                            isMyMessage && styles.myMessageText,
                        ]}
                    >
                        {item.text}
                    </Text>

                    <Text
                        style={[
                            styles.messageTime,
                            isMyMessage && styles.myMessageTime,
                        ]}
                    >
                        {formatTime(item.createdAt)}
                    </Text>
                </View>
            </View>
        );
    };

    return (
        <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
            <StatusBar
                backgroundColor={Colors.primary}
                barStyle="light-content"
            />

            {/* Header */}
            <View style={styles.header}>
                <TouchableOpacity
                    style={styles.backButton}
                    onPress={() => navigation.goBack()}
                >
                    <Ionicons name="arrow-back" size={23} color={Colors.white} />
                </TouchableOpacity>

                <View style={styles.headerInfo}>
                    {otherParticipant?.profilePhoto ? (
                        <Image
                            source={{ uri: otherParticipant.profilePhoto }}
                            style={styles.avatarImage}
                        />
                    ) : (
                        <View style={styles.avatar}>
                            <Ionicons
                                name="person"
                                size={20}
                                color={Colors.accent}
                            />
                        </View>
                    )}

                    <View style={styles.headerTextContainer}>
                        <Text style={styles.headerName} numberOfLines={1}>
                            {otherParticipant?.name || 'Chat'}
                        </Text>
                        <Text style={styles.headerSubtitle}>
                            {otherRole || 'Trimly Messages'}
                        </Text>
                    </View>
                </View>

                {!accessDenied && (
                    <TouchableOpacity
                        style={styles.detailsButton}
                        onPress={() => setDetailsVisible(true)}
                    >
                        <Ionicons
                            name="information-circle-outline"
                            size={18}
                            color={Colors.accent}
                        />
                        <Text style={styles.detailsButtonText}>Booking</Text>
                    </TouchableOpacity>
                )}
            </View>

            {/* Messages and Input */}
            <KeyboardAvoidingView
                style={styles.chatContainer}
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                keyboardVerticalOffset={0}
            >
                {accessLoading || chatLoading ? (
                    <View style={styles.centerContainer}>
                        <ActivityIndicator size="large" color={Colors.accent} />
                    </View>
                ) : accessDenied ? (
                    <View style={styles.centerContainer}>
                        <Ionicons
                            name="lock-closed-outline"
                            size={42}
                            color={Colors.textMuted}
                        />
                        <Text style={[styles.errorText, { marginTop: 12 }]}>
                            {ACCESS_DENIED_MESSAGES[chatAccess.reason] ||
                                'Chat is not available for this booking.'}
                        </Text>
                    </View>
                ) : chatError ? (
                    <View style={styles.centerContainer}>
                        <Text style={styles.errorText}>{chatError}</Text>

                        <TouchableOpacity
                            onPress={() => fetchMessages(bookingId)}
                        >
                            <Text style={styles.retryText}>Try Again</Text>
                        </TouchableOpacity>
                    </View>
                ) : (
                    <FlatList
                        ref={flatListRef}
                        data={messages}
                        keyExtractor={(item) => item._id}
                        renderItem={renderMessage}
                        contentContainerStyle={styles.messagesList}
                        ListEmptyComponent={
                            <View style={styles.emptyContainer}>
                                <Ionicons
                                    name="chatbubbles-outline"
                                    size={42}
                                    color={Colors.textMuted}
                                />
                                <Text style={styles.emptyText}>
                                    No messages yet. Start a conversation!
                                </Text>
                            </View>
                        }
                        onContentSizeChange={() =>
                            flatListRef.current?.scrollToEnd({ animated: true })
                        }
                    />
                )}

                {/* Message Input */}
                {!accessDenied && (
                <View style={styles.inputContainer}>
                    <TextInput
                        style={styles.textInput}
                        placeholder="Type a message..."
                        placeholderTextColor={Colors.textMuted}
                        value={messageText}
                        onChangeText={setMessageText}
                        multiline
                    />

                    <TouchableOpacity
                        style={[
                            styles.sendButton,
                            (!messageText.trim() || sendingMessage) &&
                            styles.disabledSendButton,
                        ]}
                        onPress={handleSendMessage}
                        disabled={!messageText.trim() || sendingMessage}
                    >
                        {sendingMessage ? (
                            <ActivityIndicator size="small" color={Colors.white} />
                        ) : (
                            <Ionicons
                                name="send"
                                size={19}
                                color={Colors.white}
                            />
                        )}
                    </TouchableOpacity>
                </View>
                )}
            </KeyboardAvoidingView>

            {/* Booking Details */}
            <Modal
                visible={detailsVisible}
                transparent
                animationType="slide"
                onRequestClose={() => setDetailsVisible(false)}
            >
                <View style={styles.modalOverlay}>
                    <TouchableOpacity
                        style={styles.modalBackdrop}
                        activeOpacity={1}
                        onPress={() => setDetailsVisible(false)}
                    />

                    <View style={styles.modalSheet}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>Booking Details</Text>
                            <TouchableOpacity onPress={() => setDetailsVisible(false)}>
                                <Ionicons name="close" size={22} color={Colors.text} />
                            </TouchableOpacity>
                        </View>

                        {bookingDetailsLoading && !bookingDetails ? (
                            <ActivityIndicator
                                style={{ marginVertical: 40 }}
                                size="large"
                                color={Colors.accent}
                            />
                        ) : bookingDetailsError && !bookingDetails ? (
                            <View style={styles.modalCenter}>
                                <Text style={styles.errorText}>
                                    {bookingDetailsError}
                                </Text>
                                <TouchableOpacity
                                    onPress={() => fetchBookingDetails(bookingId)}
                                >
                                    <Text style={styles.retryText}>Try Again</Text>
                                </TouchableOpacity>
                            </View>
                        ) : bookingDetails ? (
                            <ScrollView showsVerticalScrollIndicator={false}>
                                {/* Other participant */}
                                <View style={styles.personRow}>
                                    {otherParticipant?.profilePhoto ? (
                                        <Image
                                            source={{ uri: otherParticipant.profilePhoto }}
                                            style={styles.personPhoto}
                                        />
                                    ) : (
                                        <View style={[styles.personPhoto, styles.personPhotoFallback]}>
                                            <Ionicons
                                                name="person"
                                                size={26}
                                                color={Colors.accent}
                                            />
                                        </View>
                                    )}
                                    <View style={{ flex: 1 }}>
                                        <Text style={styles.personName}>
                                            {otherParticipant?.name || 'User'}
                                        </Text>
                                        <Text style={styles.personRole}>
                                            {otherRole || ''}
                                        </Text>
                                    </View>
                                    <View style={styles.statusBadge}>
                                        <Text style={styles.statusBadgeText}>
                                            {String(bookingDetails.status || '').replace(/_/g, ' ')}
                                        </Text>
                                    </View>
                                </View>

                                <DetailRow
                                    label="Appointment Code"
                                    value={bookingDetails.appointmentCode}
                                />
                                <DetailRow
                                    label="Date"
                                    value={formatDate(bookingDetails.bookingDate)}
                                />
                                <DetailRow
                                    label="Time"
                                    value={`${bookingDetails.startTime} - ${bookingDetails.endTime}`}
                                />
                                <DetailRow
                                    label="Branch"
                                    value={bookingDetails.branch?.name}
                                />
                                <DetailRow
                                    label="Address"
                                    value={[
                                        bookingDetails.branch?.address,
                                        bookingDetails.branch?.city,
                                    ].filter(Boolean).join(', ')}
                                />

                                <Text style={styles.sectionTitle}>Services</Text>
                                {(bookingDetails.services || []).map((service, index) => (
                                    <View
                                        key={service.serviceId || index}
                                        style={styles.serviceRow}
                                    >
                                        <View style={{ flex: 1 }}>
                                            <Text style={styles.serviceName}>
                                                {service.name}
                                            </Text>
                                            <Text style={styles.serviceMeta}>
                                                {service.durationMinutes} min
                                            </Text>
                                        </View>
                                        <Text style={styles.servicePrice}>
                                            {formatPKR(service.price)}
                                        </Text>
                                    </View>
                                ))}

                                <Text style={styles.sectionTitle}>Payment</Text>
                                <DetailRow
                                    label="Total"
                                    value={formatPKR(bookingDetails.totalAmount)}
                                />
                                <DetailRow
                                    label="Deposit Paid"
                                    value={formatPKR(bookingDetails.depositAmount)}
                                />
                                <DetailRow
                                    label="Remaining"
                                    value={formatPKR(
                                        Number(bookingDetails.totalAmount || 0) -
                                        Number(bookingDetails.depositAmount || 0)
                                    )}
                                />
                                {bookingDetails.isOffPeakBooking ? (
                                    <Text style={styles.offPeakText}>
                                        Off-peak booking
                                    </Text>
                                ) : null}
                            </ScrollView>
                        ) : null}
                    </View>
                </View>
            </Modal>
        </SafeAreaView>
    );
};

export default ChatScreen;

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: Colors.background,
    },

    header: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.primary,
        paddingHorizontal: 16,
        paddingVertical: 14,
    },

    backButton: {
        marginRight: 14,
    },

    headerInfo: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
    },

    headerTextContainer: {
        flex: 1,
    },

    avatarImage: {
        width: 40,
        height: 40,
        borderRadius: 20,
        marginRight: 11,
        borderWidth: 1,
        borderColor: Colors.accent,
    },

    detailsButton: {
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: Colors.accent,
        borderRadius: 16,
        paddingHorizontal: 10,
        paddingVertical: 6,
        marginLeft: 8,
    },

    detailsButtonText: {
        color: Colors.accent,
        fontSize: 12,
        fontWeight: '700',
        marginLeft: 4,
    },

    modalOverlay: {
        flex: 1,
        justifyContent: 'flex-end',
    },

    modalBackdrop: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: 'rgba(0,0,0,0.5)',
    },

    modalSheet: {
        backgroundColor: Colors.background,
        borderTopLeftRadius: 22,
        borderTopRightRadius: 22,
        paddingHorizontal: 18,
        paddingTop: 16,
        paddingBottom: 26,
        maxHeight: '85%',
    },

    modalHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 14,
    },

    modalTitle: {
        color: Colors.text,
        fontSize: 17,
        fontWeight: '700',
    },

    modalCenter: {
        alignItems: 'center',
        paddingVertical: 30,
    },

    personRow: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.surface,
        borderWidth: 1,
        borderColor: Colors.border,
        borderRadius: 14,
        padding: 12,
        marginBottom: 8,
    },

    personPhoto: {
        width: 52,
        height: 52,
        borderRadius: 26,
        marginRight: 12,
    },

    personPhotoFallback: {
        backgroundColor: Colors.surfaceDark,
        alignItems: 'center',
        justifyContent: 'center',
    },

    personName: {
        color: Colors.text,
        fontSize: 15,
        fontWeight: '700',
    },

    personRole: {
        color: Colors.textSecondary,
        fontSize: 12,
        marginTop: 2,
    },

    statusBadge: {
        backgroundColor: Colors.surfaceDark,
        borderRadius: 10,
        paddingHorizontal: 9,
        paddingVertical: 4,
    },

    statusBadgeText: {
        color: Colors.accent,
        fontSize: 10,
        fontWeight: '700',
    },

    detailRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingVertical: 9,
        borderBottomWidth: 1,
        borderBottomColor: Colors.border,
    },

    detailLabel: {
        color: Colors.textSecondary,
        fontSize: 13,
    },

    detailValue: {
        color: Colors.text,
        fontSize: 13,
        fontWeight: '600',
        flex: 1,
        textAlign: 'right',
        marginLeft: 16,
    },

    sectionTitle: {
        color: Colors.text,
        fontSize: 14,
        fontWeight: '700',
        marginTop: 16,
        marginBottom: 4,
    },

    serviceRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: Colors.border,
    },

    serviceName: {
        color: Colors.text,
        fontSize: 13,
        fontWeight: '600',
    },

    serviceMeta: {
        color: Colors.textMuted,
        fontSize: 11,
        marginTop: 2,
    },

    servicePrice: {
        color: Colors.text,
        fontSize: 13,
        fontWeight: '600',
    },

    offPeakText: {
        color: Colors.accent,
        fontSize: 12,
        fontWeight: '600',
        marginTop: 10,
    },

    avatar: {
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: Colors.surfaceDark,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 11,
    },

    headerName: {
        color: Colors.white,
        fontSize: 16,
        fontWeight: '600',
    },

    headerSubtitle: {
        color: Colors.textMuted,
        fontSize: 12,
        marginTop: 3,
    },

    chatContainer: {
        flex: 1,
    },

    messagesList: {
        paddingHorizontal: 15,
        paddingVertical: 18,
        flexGrow: 1,
    },

    messageRow: {
        flexDirection: 'row',
        marginBottom: 12,
    },

    myMessageRow: {
        justifyContent: 'flex-end',
    },

    otherMessageRow: {
        justifyContent: 'flex-start',
    },

    messageBubble: {
        maxWidth: '80%',
        paddingHorizontal: 13,
        paddingVertical: 9,
        borderRadius: 14,
    },

    myMessage: {
        backgroundColor: Colors.primary,
        borderBottomRightRadius: 3,
    },

    otherMessage: {
        backgroundColor: Colors.surface,
        borderBottomLeftRadius: 3,
        borderWidth: 1,
        borderColor: Colors.border,
    },

    messageText: {
        fontSize: 14,
        color: Colors.text,
        lineHeight: 20,
    },

    myMessageText: {
        color: Colors.white,
    },

    messageTime: {
        fontSize: 10,
        color: Colors.textMuted,
        textAlign: 'right',
        marginTop: 5,
    },

    myMessageTime: {
        color: Colors.textMuted,
    },

    inputContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 10,
        backgroundColor: Colors.surface,
        borderTopWidth: 1,
        borderTopColor: Colors.border,
    },

    textInput: {
        flex: 1,
        maxHeight: 100,
        minHeight: 42,
        backgroundColor: Colors.background,
        borderRadius: 22,
        paddingHorizontal: 16,
        paddingVertical: 10,
        color: Colors.text,
        fontSize: 14,
        borderWidth: 1,
        borderColor: Colors.border,
    },

    sendButton: {
        width: 42,
        height: 42,
        borderRadius: 21,
        backgroundColor: Colors.primary,
        alignItems: 'center',
        justifyContent: 'center',
        marginLeft: 9,
    },

    disabledSendButton: {
        opacity: 0.5,
    },

    centerContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
    },

    errorText: {
        color: Colors.error,
        fontSize: 14,
        textAlign: 'center',
    },

    retryText: {
        color: Colors.accent,
        fontWeight: '600',
        marginTop: 12,
    },

    emptyContainer: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 30,
    },

    emptyText: {
        color: Colors.textSecondary,
        fontSize: 14,
        textAlign: 'center',
        marginTop: 12,
    },
});