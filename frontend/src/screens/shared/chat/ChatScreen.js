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
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { getBarberSocket } from '../../../services/barberSocket';
import useChatStore from '../../../store/useChatStore';
import useAuthStore from '../../../store/useAuthStore';
import Colors from '../../../constants/Colors';

const ChatScreen = ({ route, navigation }) => {
    const { bookingId } = route.params;

    const flatListRef = useRef(null);
    const [messageText, setMessageText] = useState('');

    const user = useAuthStore((state) => state.user);
    const currentUserId = user?._id || user?.id;

    const {
        conversations,
        messages,
        chatLoading,
        sendingMessage,
        chatError,
        fetchMessages,
        fetchMyConversations,
        sendMessage,
        addMessage,
        markAsRead,
    } = useChatStore();

    // Find the other participant from the conversations list
    const conversation = conversations.find(
        (item) => String(item.bookingId?._id || item.bookingId) === String(bookingId)
    );

    const otherParticipant = conversation?.participants?.find(
        (participant) =>
            String(participant._id || participant) !== String(currentUserId)
    );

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
            if (!conversations.length) {
                await fetchMyConversations();
            }

            await fetchMessages(bookingId);
            await markAsRead(bookingId);
        };

        loadChat();
    }, [bookingId]);
    useEffect(() => {
        navigation.getParent()?.setOptions({
            tabBarStyle: { display: 'none' },
        });

        return () => {
            navigation.getParent()?.setOptions({
                tabBarStyle: undefined,
            });
        };
    }, [navigation]);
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
                    <View style={styles.avatar}>
                        <Ionicons
                            name="person"
                            size={20}
                            color={Colors.accent}
                        />
                    </View>

                    <View>
                        <Text style={styles.headerName}>
                            {otherParticipant?.name || 'Chat'}
                        </Text>
                        <Text style={styles.headerSubtitle}>
                            Trimly Messages
                        </Text>
                    </View>
                </View>
            </View>

            {/* Messages and Input */}
            <KeyboardAvoidingView
                style={styles.chatContainer}
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                keyboardVerticalOffset={0}
            >
                {chatLoading ? (
                    <View style={styles.centerContainer}>
                        <ActivityIndicator size="large" color={Colors.accent} />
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
            </KeyboardAvoidingView>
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
        flexDirection: 'row',
        alignItems: 'center',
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