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
import { pkr as formatPKR } from '../../../utils/formatMoney';
import { useTheme, useThemedStyles } from '../../../theme/useTheme';
import { ACCESS_MESSAGES, MESSAGE_MAX, hasOlder, visibleCode } from '../../../utils/chatRules';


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

const SummaryRow = ({ label, value, strong }) => {
    const styles = useThemedStyles(makeStyles);
    return (
        <View style={styles.summaryRow}>
            <Text style={[styles.summaryLabel, strong && styles.summaryLabelStrong]}>
                {label}
            </Text>
            <Text style={[styles.summaryValue, strong && styles.summaryValueStrong]}>
                {value}
            </Text>
        </View>
    );
};

const ChatScreen = ({ route, navigation }) => {
    const styles = useThemedStyles(makeStyles);
    const { colors: c } = useTheme();
    const statusPills = {
        CONFIRMED: { label: 'Confirmed', bg: c.success, color: c.onSuccess },
        COMPLETED: { label: 'Completed', bg: c.info, color: c.onInfo },
    };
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
                backgroundColor={c.chrome}
                barStyle="light-content"
            />

            {/* Header */}
            <View style={styles.header}>
                <TouchableOpacity
                    style={styles.backButton} accessibilityRole="button" accessibilityLabel="Back"
                    onPress={() => navigation.goBack()}
                >
                    <Ionicons name="arrow-back" size={23} color={c.onChrome} />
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
                                color={c.onChrome}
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
                        style={styles.detailsButton} accessibilityRole="button" accessibilityLabel="Booking details"
                        onPress={() => setDetailsVisible(true)}
                    >
                        <Ionicons
                            name="information-circle-outline"
                            size={18}
                            color={c.onChrome}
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
                        <ActivityIndicator size="large" color={c.text} />
                    </View>
                ) : accessDenied ? (
                    <View style={styles.centerContainer}>
                        <Ionicons
                            name="lock-closed-outline"
                            size={42}
                            color={c.textMuted}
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
                                    color={c.textMuted}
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
                                    ? <ActivityIndicator size="small" color={c.text} />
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
                            color={c.onChromeMuted}
                        />
                        <Text style={styles.readOnlyText}>
                            Completed visit. You can no longer send messages.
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
                        accessibilityLabel="Message" placeholder="Type a message…"
                        placeholderTextColor={c.onCardMuted}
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
                        accessibilityRole="button" accessibilityLabel="Send message"
                        onPress={handleSendMessage}
                        disabled={!messageText.trim() || sendingMessage}
                    >
                        {sendingMessage ? (
                            <ActivityIndicator size="small" color={c.onSelected} />
                        ) : (
                            <Ionicons
                                name="send"
                                size={19}
                                color={c.onSelected}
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
                        style={styles.modalBackdrop} accessible={false}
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
                                    style={styles.sheetClose} accessibilityRole="button" accessibilityLabel="Close booking details"
                                    onPress={() => setDetailsVisible(false)}
                                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                >
                                    <Ionicons name="close" size={18} color={c.onChrome} />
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
                                                <Ionicons name="person" size={22} color={c.onChrome} />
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
                                            const pill = statusPills[bookingDetails.status] || {
                                                label: String(bookingDetails.status || '')
                                                    .replace(/_/g, ' ')
                                                    .toLowerCase()
                                                    .replace(/^./, (c) => c.toUpperCase()),
                                                bg: c.card,
                                                color: c.onCard,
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
                                            <Ionicons name="ticket-outline" size={14} color={c.onChrome} />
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
                                color={c.onCard}
                            />
                        ) : bookingDetailsError && !bookingDetails ? (
                            <View style={styles.modalCenter}>
                                <Text style={[styles.errorText, styles.sheetError]}>
                                    {bookingDetailsError}
                                </Text>
                                <TouchableOpacity
                                    onPress={() => fetchBookingDetails(bookingId)}
                                >
                                    <Text style={[styles.retryText, styles.sheetRetry]}>Try Again</Text>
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
                                        <Ionicons name="storefront-outline" size={18} color={c.goldOnCard} />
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
                                        <Ionicons name="moon-outline" size={13} color={c.goldOnCard} />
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

const makeStyles = ({ colors: c, typography: t, radius, spacing, minTouchSize, luxury }) => ({
    sheetError: { color: c.onError },
    sheetRetry: { color: c.onCard },
    olderButton: { alignSelf: 'center', paddingVertical: 10, paddingHorizontal: 16, marginBottom: 6 },
    olderText: { color: c.text, fontSize: 12, fontWeight: '700' },
    sendError: { color: c.danger, fontSize: 12, paddingHorizontal: 16, paddingTop: 6 },
    container: {
        flex: 1,
        backgroundColor: c.chrome,
    },

    header: {
        ...luxury.glass, borderWidth: 0, borderBottomLeftRadius: radius.card, borderBottomRightRadius: radius.card, zIndex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: c.chrome,
        paddingHorizontal: spacing.sm,
        paddingVertical: spacing.sm,
    },

    backButton: {
        width: minTouchSize, minHeight: minTouchSize, alignItems: 'center', justifyContent: 'center',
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
        borderColor: c.onChrome,
    },

    detailsButton: {
        minHeight: minTouchSize, maxWidth: '40%',
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: c.onChrome,
        borderRadius: 16,
        paddingHorizontal: 10,
        paddingVertical: 6,
        marginLeft: 8,
    },

    detailsButtonText: {
        flexShrink: 1,
        color: c.onChrome,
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
        backgroundColor: c.photoShade,
    },

    modalSheet: {
        backgroundColor: c.card,
        borderTopLeftRadius: 26,
        borderTopRightRadius: 26,
        overflow: 'hidden',
        maxHeight: '90%',
    },

    sheetHero: {
        backgroundColor: c.chrome,
        paddingHorizontal: 20,
        paddingTop: 10,
        paddingBottom: 22,
    },

    sheetHandle: {
        alignSelf: 'center',
        width: 38,
        height: 4,
        borderRadius: 2,
        backgroundColor: c.outline,
        marginBottom: 14,
    },

    sheetTopRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 16,
    },

    sheetTitle: {
        color: c.onChromeMuted,
        fontSize: 13,
        fontWeight: '600',
    },

    sheetClose: {
        width: 30,
        height: 30,
        borderRadius: 15,
        backgroundColor: c.action,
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
        backgroundColor: c.action,
        borderWidth: 1,
        borderColor: c.outline,
        alignItems: 'center',
        justifyContent: 'center',
    },

    personName: {
        color: c.onChrome,
        fontSize: 15,
        fontWeight: '700',
    },

    personRole: {
        color: c.onChromeMuted,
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
        color: c.onChrome,
        fontSize: 30,
        fontWeight: '700',
        letterSpacing: -0.5,
    },

    heroDate: {
        color: c.onChrome,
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
        borderColor: c.outline,
        backgroundColor: c.action,
    },

    codeText: {
        color: c.onChrome,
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
        borderColor: c.cardDivider,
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
        backgroundColor: c.warning,
        alignItems: 'center',
        justifyContent: 'center',
    },

    placeName: {
        color: c.onCard,
        fontSize: 15,
        fontWeight: '700',
    },

    placeAddress: {
        color: c.onCardMuted,
        fontSize: 12,
        lineHeight: 17,
        marginTop: 2,
    },

    sectionTitle: {
        color: c.onCard,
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
        borderBottomColor: c.cardDivider,
    },

    serviceName: {
        color: c.onCard,
        fontSize: 14,
        fontWeight: '600',
    },

    serviceMeta: {
        color: c.onCardMuted,
        fontSize: 12,
        marginTop: 2,
    },

    servicePrice: {
        color: c.onCard,
        fontSize: 14,
        fontWeight: '600',
    },

    summaryBox: {
        marginTop: 18,
        padding: 16,
        borderRadius: 16,
        backgroundColor: c.card,
        borderWidth: 1,
        borderColor: c.cardDivider,
    },

    summaryRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 5,
    },

    summaryLabel: {
        color: c.onCardMuted,
        fontSize: 13,
    },

    summaryValue: {
        color: c.onCard,
        fontSize: 13,
        fontWeight: '600',
    },

    summaryDivider: {
        height: 1,
        backgroundColor: c.cardDivider,
        marginVertical: 8,
    },

    summaryLabelStrong: {
        color: c.onCard,
        fontSize: 14,
        fontWeight: '700',
    },

    summaryValueStrong: {
        color: c.goldOnCard,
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
        backgroundColor: c.warning,
    },

    offPeakText: {
        color: c.goldOnCard,
        fontSize: 12,
        fontWeight: '600',
    },

    avatar: {
        width: 40,
        height: 40,
        borderRadius: 20,
        backgroundColor: c.action,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 11,
    },

    headerName: {
        color: c.onChrome,
        fontSize: 16,
        fontWeight: '600',
    },

    headerSubtitle: {
        color: c.onChromeMuted,
        fontSize: 12,
        marginTop: 3,
    },

    chatContainer: {
        backgroundColor: c.background,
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
        ...luxury.panel,
        maxWidth: '84%',
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
        borderRadius: radius.card,
    },

    myMessage: {
        backgroundColor: c.action,
        borderBottomRightRadius: 3,
    },

    otherMessage: {
        backgroundColor: luxury.paper,
        borderBottomLeftRadius: 3,
        borderWidth: 1,
        borderColor: c.cardDivider,
    },

    messageText: { ...t.body, color: c.onCard },

    myMessageText: {
        color: c.onAction,
    },

    messageTime: {
        ...t.caption,
        color: c.onCardMuted,
        textAlign: 'right',
        marginTop: 5,
    },

    myMessageTime: {
        color: c.onChromeMuted,
    },

    readOnlyBar: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 16,
        paddingVertical: 14,
        borderTopWidth: 1,
        borderTopColor: c.outline,
        backgroundColor: c.chrome,
    },

    readOnlyText: {
        flex: 1,
        color: c.onChromeMuted,
        fontSize: 12,
        lineHeight: 17,
    },

    inputContainer: {
        flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm,
        padding: spacing.md, backgroundColor: c.chrome,
    },
    textInput: {
        ...t.body, flex: 1, maxHeight: 140, minHeight: minTouchSize,
        backgroundColor: c.card, borderRadius: radius.card,
        paddingHorizontal: spacing.lg, paddingVertical: spacing.md, color: c.onCard,
    },
    sendButton: {
        width: minTouchSize, height: minTouchSize, borderRadius: radius.pill,
        backgroundColor: c.selected, alignItems: 'center', justifyContent: 'center',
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
        color: c.danger,
        fontSize: 14,
        textAlign: 'center',
    },

    retryText: {
        minHeight: minTouchSize,
        paddingVertical: spacing.md,
        color: c.text,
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
        color: c.textMuted,
        fontSize: 14,
        textAlign: 'center',
        marginTop: 12,
    },
});