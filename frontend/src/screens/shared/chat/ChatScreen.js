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
import { ACCESS_MESSAGES, MESSAGE_MAX, hasOlder, visibleCode } from '../../../utils/chatRules';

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

// "14:00" -> "2:00 PM"
const formatTime12 = (time) => {
    if (!time || !String(time).includes(':')) return time || '';

    const [hours, minutes] = String(time).split(':').map(Number);
    const suffix = hours >= 12 ? 'PM' : 'AM';
    const hour12 = hours % 12 || 12;

    return `${hour12}:${String(minutes).padStart(2, '0')} ${suffix}`;
};

const STATUS_PILLS = {
    CONFIRMED: { label: 'Confirmed', bg: 'rgba(77,155,115,0.2)', color: '#86D4A9' },
    COMPLETED: { label: 'Completed', bg: 'rgba(229,184,117,0.18)', color: Colors.accent },
};

const SummaryRow = ({ label, value, strong }) => (
    <View style={styles.summaryRow}>
        <Text style={[styles.summaryLabel, strong && styles.summaryLabelStrong]}>
            {label}
        </Text>
        <Text style={[styles.summaryValue, strong && styles.summaryValueStrong]}>
            {value}
        </Text>
    </View>
);

const ChatScreen = ({ route, navigation }) => {
    const { bookingId } = route.params;

    const flatListRef = useRef(null);
    const [messageText, setMessageText] = useState('');
    const [detailsVisible, setDetailsVisible] = useState(false);
    const [sendError, setSendError] = useState('');
    // Loading earlier messages must not jump the list to the newest one.
    const keepPosition = useRef(false);

    const user = useAuthStore((state) => state.user);
    const currentUserId = user?._id || user?.id;

    const {
        conversations,
        messages,
        pagination,
        loadingOlder,
        fetchOlderMessages,
        chatLoading,
        sendingMessage,
        chatError,
        chatAccess,
        accessLoading,
        bookingDetails,
        bookingDetailsLoading,
        bookingDetailsError,
        fetchMessages,
        refreshMessages,
        fetchMyConversations,
        checkChatAccess,
        fetchBookingDetails,
        clearActiveChat,
        sendMessage,
        addMessage,
        markAsRead,
        applyChatStatusUpdate,
    } = useChatStore();

    // canRead / canSend come from the backend; fall back to canChat for older responses
    const canRead = chatAccess ? (chatAccess.canRead ?? chatAccess.canChat) : true;
    const canSend = chatAccess ? (chatAccess.canSend ?? chatAccess.canChat) : true;
    const accessDenied = !!chatAccess && !canRead;
    const isReadOnly = !!chatAccess && canRead && !canSend;

    const ACCESS_DENIED_MESSAGES = ACCESS_MESSAGES;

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

        // No room is joined until the server confirms this account may read the chat.
        if (!socket || !chatAccess || !canRead || String(chatAccess.bookingId) !== String(bookingId)) return;

        const joinChatRoom = () => {
            socket.emit('join_booking_chat', { bookingId });
        };

        // The room and any messages sent meanwhile are lost with the connection.
        const handleConnect = async () => {
            joinChatRoom();
            const latest = await refreshMessages(bookingId);
            if (latest.success) markAsRead(bookingId);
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

        const handleStatusUpdated = (payload) => {
            if (String(payload?.bookingId) === String(bookingId)) {
                applyChatStatusUpdate(payload);
            }
        };

        socket.on('receive_message', handleReceiveMessage);
        socket.on('booking_chat_status_updated', handleStatusUpdated);

        if (socket.connected) {
            joinChatRoom();
        }

        socket.on('connect', handleConnect);

        return () => {
            socket.off('receive_message', handleReceiveMessage);
            socket.off('booking_chat_status_updated', handleStatusUpdated);
            socket.off('connect', handleConnect);

            if (socket.connected) {
                socket.emit('leave_booking_chat', { bookingId });
            }
        };
    }, [bookingId, addMessage, markAsRead, currentUserId, applyChatStatusUpdate, refreshMessages, canRead, chatAccess?.bookingId]);

    useEffect(() => {
        const loadChat = async () => {
            const access = await checkChatAccess(bookingId);

            // Chat is not allowed for this booking
            if (!access?.success || !(access.data?.canRead ?? access.data?.canChat)) return;

            fetchBookingDetails(bookingId);

            if (!conversations.length) {
                await fetchMyConversations();
            }

            await fetchMessages(bookingId);
            await markAsRead(bookingId);
        };

        loadChat();

        return () => {
            clearActiveChat(bookingId);
        };
    }, [bookingId]);

    const handleSendMessage = async () => {
        const text = messageText.trim();

        if (!text || sendingMessage || text.length > MESSAGE_MAX) return;

        setMessageText('');
        setSendError('');

        const result = await sendMessage(bookingId, { text });

        if (result?.success === false && !result.stale) {
            setMessageText(text);
            if (!result.accessChanged) setSendError(result.error || 'Message not sent. Try again.');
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
                        ListHeaderComponent={hasOlder(pagination) ? (
                            <TouchableOpacity
                                style={styles.olderButton}
                                disabled={loadingOlder}
                                onPress={() => { keepPosition.current = true; fetchOlderMessages(bookingId); }}
                            >
                                {loadingOlder
                                    ? <ActivityIndicator size="small" color={Colors.accent} />
                                    : <Text style={styles.olderText}>Load earlier messages</Text>}
                            </TouchableOpacity>
                        ) : null}
                        onContentSizeChange={() => {
                            if (keepPosition.current) { keepPosition.current = false; return; }
                            flatListRef.current?.scrollToEnd({ animated: true });
                        }}
                    />
                )}

                {/* Completed booking: history only */}
                {isReadOnly && (
                    <View style={styles.readOnlyBar}>
                        <Ionicons
                            name="lock-closed-outline"
                            size={16}
                            color={Colors.textMuted}
                        />
                        <Text style={styles.readOnlyText}>
                            This booking is completed. You can read the
                            conversation but can no longer send messages.
                        </Text>
                    </View>
                )}

                {/* Message Input */}
                {!accessDenied && !isReadOnly && !!sendError && (
                    <Text style={styles.sendError}>{sendError}</Text>
                )}
                {!accessDenied && !isReadOnly && (
                <View style={styles.inputContainer}>
                    <TextInput
                        style={styles.textInput}
                        placeholder="Type a message..."
                        placeholderTextColor={Colors.textMuted}
                        value={messageText}
                        onChangeText={text => { setMessageText(text); if (sendError) setSendError(""); }}
                        maxLength={MESSAGE_MAX}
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
                visible={detailsVisible && !accessDenied}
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
                        {/* Dark ticket header: who, when, code */}
                        <View style={styles.sheetHero}>
                            <View style={styles.sheetHandle} />

                            <View style={styles.sheetTopRow}>
                                <Text style={styles.sheetTitle}>Booking details</Text>
                                <TouchableOpacity
                                    style={styles.sheetClose}
                                    onPress={() => setDetailsVisible(false)}
                                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                >
                                    <Ionicons name="close" size={18} color={Colors.textLight} />
                                </TouchableOpacity>
                            </View>

                            {bookingDetails ? (
                                <>
                                    <View style={styles.personRow}>
                                        {otherParticipant?.profilePhoto ? (
                                            <Image
                                                source={{ uri: otherParticipant.profilePhoto }}
                                                style={styles.personPhoto}
                                            />
                                        ) : (
                                            <View style={[styles.personPhoto, styles.personPhotoFallback]}>
                                                <Ionicons name="person" size={22} color={Colors.accent} />
                                            </View>
                                        )}

                                        <View style={{ flex: 1 }}>
                                            <Text style={styles.personName} numberOfLines={1}>
                                                {otherParticipant?.name || 'User'}
                                            </Text>
                                            <Text style={styles.personRole}>
                                                {otherRole || ''}
                                            </Text>
                                        </View>

                                        {(() => {
                                            const pill = STATUS_PILLS[bookingDetails.status] || {
                                                label: String(bookingDetails.status || '')
                                                    .replace(/_/g, ' ')
                                                    .toLowerCase()
                                                    .replace(/^./, (c) => c.toUpperCase()),
                                                bg: 'rgba(255,255,255,0.1)',
                                                color: '#D8CFC3',
                                            };

                                            return (
                                                <View style={[styles.statusBadge, { backgroundColor: pill.bg }]}>
                                                    <Text style={[styles.statusBadgeText, { color: pill.color }]}>
                                                        {pill.label}
                                                    </Text>
                                                </View>
                                            );
                                        })()}
                                    </View>

                                    <Text style={styles.heroTime}>
                                        {formatTime12(bookingDetails.startTime)} - {formatTime12(bookingDetails.endTime)}
                                    </Text>
                                    <Text style={styles.heroDate}>
                                        {formatDate(bookingDetails.bookingDate)}
                                    </Text>

                                    {visibleCode(bookingDetails, currentUserId) ? (
                                        <View style={styles.codeChip}>
                                            <Ionicons name="ticket-outline" size={14} color={Colors.accent} />
                                            <Text style={styles.codeText}>
                                                {visibleCode(bookingDetails, currentUserId)}
                                            </Text>
                                        </View>
                                    ) : null}
                                </>
                            ) : null}
                        </View>

                        {/* Tear-off line */}
                        <View style={styles.tearWrap}>
                            <View style={styles.tearLine} />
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
                            <ScrollView
                                style={styles.sheetBody}
                                contentContainerStyle={styles.sheetBodyContent}
                                showsVerticalScrollIndicator={false}
                            >
                                {/* Where */}
                                <View style={styles.placeRow}>
                                    <View style={styles.placeIcon}>
                                        <Ionicons name="storefront-outline" size={18} color={Colors.secondary} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={styles.placeName}>
                                            {bookingDetails.branch?.name || 'Salon'}
                                        </Text>
                                        {[
                                            bookingDetails.branch?.address,
                                            bookingDetails.branch?.city,
                                        ].filter(Boolean).length > 0 ? (
                                            <Text style={styles.placeAddress}>
                                                {[
                                                    bookingDetails.branch?.address,
                                                    bookingDetails.branch?.city,
                                                ].filter(Boolean).join(', ')}
                                            </Text>
                                        ) : null}
                                    </View>
                                </View>

                                {/* Services */}
                                <Text style={styles.sectionTitle}>Services</Text>
                                {(bookingDetails.services || []).map((service, index) => (
                                    <View
                                        key={service.serviceId || index}
                                        style={styles.serviceRow}
                                    >
                                        <View style={{ flex: 1 }}>
                                            <Text style={styles.serviceName}>{service.name}</Text>
                                            <Text style={styles.serviceMeta}>
                                                {service.durationMinutes} min
                                            </Text>
                                        </View>
                                        <Text style={styles.servicePrice}>
                                            {formatPKR(service.price)}
                                        </Text>
                                    </View>
                                ))}

                                {/* Payment summary */}
                                <View style={styles.summaryBox}>
                                    <SummaryRow
                                        label="Total"
                                        value={formatPKR(bookingDetails.totalAmount)}
                                    />
                                    <SummaryRow
                                        label="Deposit paid"
                                        value={formatPKR(bookingDetails.depositAmount)}
                                    />
                                    <View style={styles.summaryDivider} />
                                    <SummaryRow
                                        strong
                                        label="Due at the salon"
                                        value={formatPKR(
                                            Number(bookingDetails.totalAmount || 0) -
                                            Number(bookingDetails.depositAmount || 0)
                                        )}
                                    />
                                </View>

                                {bookingDetails.isOffPeakBooking ? (
                                    <View style={styles.offPeakPill}>
                                        <Ionicons name="moon-outline" size={13} color={Colors.secondary} />
                                        <Text style={styles.offPeakText}>Off-peak booking</Text>
                                    </View>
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
    olderButton: { alignSelf: 'center', paddingVertical: 10, paddingHorizontal: 16, marginBottom: 6 },
    olderText: { color: Colors.accent, fontSize: 12, fontWeight: '700' },
    sendError: { color: Colors.error, fontSize: 12, paddingHorizontal: 16, paddingTop: 6 },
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
        borderTopLeftRadius: 26,
        borderTopRightRadius: 26,
        overflow: 'hidden',
        maxHeight: '90%',
    },

    sheetHero: {
        backgroundColor: Colors.primary,
        paddingHorizontal: 20,
        paddingTop: 10,
        paddingBottom: 22,
    },

    sheetHandle: {
        alignSelf: 'center',
        width: 38,
        height: 4,
        borderRadius: 2,
        backgroundColor: Colors.borderDark,
        marginBottom: 14,
    },

    sheetTopRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 16,
    },

    sheetTitle: {
        color: Colors.textMuted,
        fontSize: 13,
        fontWeight: '600',
    },

    sheetClose: {
        width: 30,
        height: 30,
        borderRadius: 15,
        backgroundColor: Colors.surfaceDark,
        alignItems: 'center',
        justifyContent: 'center',
    },

    modalCenter: {
        alignItems: 'center',
        paddingVertical: 30,
    },

    personRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 20,
    },

    personPhoto: {
        width: 44,
        height: 44,
        borderRadius: 22,
        marginRight: 12,
    },

    personPhotoFallback: {
        backgroundColor: Colors.surfaceDark,
        borderWidth: 1,
        borderColor: Colors.borderDark,
        alignItems: 'center',
        justifyContent: 'center',
    },

    personName: {
        color: Colors.textLight,
        fontSize: 15,
        fontWeight: '700',
    },

    personRole: {
        color: Colors.textMuted,
        fontSize: 12,
        marginTop: 2,
    },

    statusBadge: {
        borderRadius: 12,
        paddingHorizontal: 11,
        paddingVertical: 5,
    },

    statusBadgeText: {
        fontSize: 12,
        fontWeight: '700',
    },

    heroTime: {
        color: Colors.white,
        fontSize: 30,
        fontWeight: '700',
        letterSpacing: -0.5,
    },

    heroDate: {
        color: Colors.accent,
        fontSize: 14,
        fontWeight: '600',
        marginTop: 4,
    },

    codeChip: {
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: 6,
        marginTop: 16,
        paddingHorizontal: 11,
        paddingVertical: 6,
        borderRadius: 9,
        borderWidth: 1,
        borderColor: Colors.borderDark,
        backgroundColor: Colors.surfaceDark,
    },

    codeText: {
        color: Colors.textLight,
        fontSize: 13,
        fontWeight: '600',
        letterSpacing: 0.5,
    },

    tearWrap: {
        height: 1,
        marginHorizontal: 20,
        overflow: 'hidden',
    },

    tearLine: {
        height: 2,
        borderWidth: 1,
        borderStyle: 'dashed',
        borderColor: Colors.border,
        borderRadius: 1,
    },

    sheetBody: {
        flexGrow: 0,
    },

    sheetBodyContent: {
        paddingHorizontal: 20,
        paddingTop: 20,
        paddingBottom: 30,
    },

    placeRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },

    placeIcon: {
        width: 40,
        height: 40,
        borderRadius: 12,
        backgroundColor: Colors.surfaceSecondary,
        alignItems: 'center',
        justifyContent: 'center',
    },

    placeName: {
        color: Colors.text,
        fontSize: 15,
        fontWeight: '700',
    },

    placeAddress: {
        color: Colors.textSecondary,
        fontSize: 12,
        lineHeight: 17,
        marginTop: 2,
    },

    sectionTitle: {
        color: Colors.text,
        fontSize: 15,
        fontWeight: '700',
        marginTop: 24,
        marginBottom: 4,
    },

    serviceRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 11,
        borderBottomWidth: 1,
        borderBottomColor: Colors.border,
    },

    serviceName: {
        color: Colors.text,
        fontSize: 14,
        fontWeight: '600',
    },

    serviceMeta: {
        color: Colors.textSecondary,
        fontSize: 12,
        marginTop: 2,
    },

    servicePrice: {
        color: Colors.text,
        fontSize: 14,
        fontWeight: '600',
    },

    summaryBox: {
        marginTop: 18,
        padding: 16,
        borderRadius: 16,
        backgroundColor: Colors.surface,
        borderWidth: 1,
        borderColor: Colors.border,
    },

    summaryRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 5,
    },

    summaryLabel: {
        color: Colors.textSecondary,
        fontSize: 13,
    },

    summaryValue: {
        color: Colors.text,
        fontSize: 13,
        fontWeight: '600',
    },

    summaryDivider: {
        height: 1,
        backgroundColor: Colors.border,
        marginVertical: 8,
    },

    summaryLabelStrong: {
        color: Colors.text,
        fontSize: 14,
        fontWeight: '700',
    },

    summaryValueStrong: {
        color: Colors.secondary,
        fontSize: 18,
        fontWeight: '700',
    },

    offPeakPill: {
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: 6,
        marginTop: 14,
        paddingHorizontal: 11,
        paddingVertical: 6,
        borderRadius: 10,
        backgroundColor: Colors.surfaceSecondary,
    },

    offPeakText: {
        color: Colors.secondary,
        fontSize: 12,
        fontWeight: '600',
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

    readOnlyBar: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 16,
        paddingVertical: 14,
        borderTopWidth: 1,
        borderTopColor: Colors.borderDark,
        backgroundColor: Colors.primary,
    },

    readOnlyText: {
        flex: 1,
        color: Colors.textMuted,
        fontSize: 12,
        lineHeight: 17,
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