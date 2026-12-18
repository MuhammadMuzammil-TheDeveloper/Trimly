

import React, { useEffect, useMemo, useState } from 'react';

import {
    View,
    Text,
    Image,
    FlatList,
    TouchableOpacity,
    StatusBar,
    TextInput,
    StyleSheet
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { getBarberSocket } from '../../../services/barberSocket';

import useChatStore from '../../../store/useChatStore';
import useAuthStore from '../../../store/useAuthStore';
import Colors from '../../../constants/Colors';

const TAB_UPCOMING = 'UPCOMING';
const TAB_COMPLETED = 'COMPLETED';

// Which tab a conversation belongs to. Conversations the backend marks as
// unreadable (e.g. cancelled bookings) are hidden. Older backend responses
// without a status are treated as upcoming.
const getTab = (item) => {
    if (item.canRead === false) return null;

    const status = item.bookingId?.status;

    if (status === 'COMPLETED') return TAB_COMPLETED;
    return TAB_UPCOMING;
};

export default function ChatListScreen({ navigation }) {
    const [searchText, setSearchText] = useState('');
    const [activeTab, setActiveTab] = useState(TAB_UPCOMING);

    const { user } = useAuthStore();

    const {
        conversations,
        conversationsLoading,
        chatError,
        fetchMyConversations,
        updateConversationLastMessage,
        applyChatStatusUpdate,
    } = useChatStore();

    useEffect(() => {
        fetchMyConversations();
    }, [fetchMyConversations]);

    // Refresh whenever the inbox comes back into view (e.g. after a chat closes)
    useEffect(() => {
        const unsubscribe = navigation.addListener('focus', () => {
            fetchMyConversations();
        });

        return unsubscribe;
    }, [navigation, fetchMyConversations]);

    // LISTEN FOR NEW MESSAGE NOTIFICATIONS
    useEffect(() => {
        const socket = getBarberSocket();

        if (!socket) {
            console.log('ChatList: Socket not available');
            return;
        }

        const handleNewMessage = (payload) => {
            console.log('New message notification:', payload);

            const conversationFound = updateConversationLastMessage(
                payload.bookingId,
                payload.message,
                true
            );

            if (!conversationFound) {
                fetchMyConversations();
            }
        };

        // A booking was completed: its chat moves to the Completed tab
        const handleStatusUpdated = (payload) => {
            applyChatStatusUpdate(payload);
            fetchMyConversations();
        };

        socket.on('new_message_notification', handleNewMessage);
        socket.on('booking_chat_status_updated', handleStatusUpdated);

        return () => {
            socket.off('new_message_notification', handleNewMessage);
            socket.off('booking_chat_status_updated', handleStatusUpdated);
        };
    }, [updateConversationLastMessage, fetchMyConversations, applyChatStatusUpdate]);

    // Conversations per tab, plus unread totals for the tab badges
    const tabData = useMemo(() => {
        const data = {
            [TAB_UPCOMING]: { items: [], unread: 0 },
            [TAB_COMPLETED]: { items: [], unread: 0 },
        };

        conversations.forEach((item) => {
            const tab = getTab(item);
            if (!tab) return;

            data[tab].items.push(item);
            data[tab].unread += item.unreadCount || 0;
        });

        return data;
    }, [conversations]);

    // FILTER CONVERSATIONS
    const filteredConversations = useMemo(() => {
        const query = searchText.trim().toLowerCase();

        const tabItems = tabData[activeTab].items;

        if (!query) return tabItems;

        return tabItems.filter((item) => {
            const otherParticipant = item.participants?.find(
                (participant) =>
                    String(participant._id) !==
                    String(user?._id || user?.id)
            );

            const name = otherParticipant?.name || '';
            const bookingCode = item.bookingId?.appointmentCode || '';
            const lastMessage = item.lastMessage || '';

            return (
                name.toLowerCase().includes(query) ||
                bookingCode.toLowerCase().includes(query) ||
                lastMessage.toLowerCase().includes(query)
            );
        });
    }, [tabData, activeTab, searchText, user]);

    const handleOpenChat = (bookingId) => {
        navigation.navigate('ChatScreen', {
            bookingId,
        });
    };

    // RENDER CONVERSATION
    const renderConversation = ({ item }) => {
        const currentUserId = user?._id || user?.id;
        const unreadCount = item.unreadCount || 0;
        const hasUnread = unreadCount > 0;

        const otherParticipant = item.participants?.find(
            (participant) =>
                String(participant._id) !== String(currentUserId)
        );

        const name = otherParticipant?.name || 'User';
        const profilePhoto = otherParticipant?.profilePhoto;

        const isCompleted = item.bookingId?.status === 'COMPLETED';

        const lastMessage =
            item.lastMessage ||
            (isCompleted ? 'No messages' : 'Start a conversation');

        const bookingCode =
            item.bookingId?.appointmentCode || 'Booking';

        const bookingDate = item.bookingId?.bookingDate
            ? new Date(item.bookingId.bookingDate).toLocaleDateString(
                'en-GB',
                {
                    day: 'numeric',
                    month: 'short',
                }
            )
            : '';

        return (
            <TouchableOpacity
                style={styles.conversationItem}
                activeOpacity={0.7}
                onPress={() => handleOpenChat(item.bookingId?._id)}
            >
                {profilePhoto ? (
                    <Image
                        source={{ uri: profilePhoto }}
                        style={styles.avatar}
                    />
                ) : (
                    <View style={styles.avatarFallback}>
                        <Ionicons
                            name="person"
                            size={23}
                            color={Colors.accent}
                        />
                    </View>
                )}

                <View style={styles.conversationDetails}>
                    <View style={styles.nameRow}>
                        <Text style={styles.name} numberOfLines={1}>
                            {name}
                        </Text>

                        <Text style={styles.time}>
                            {item.lastMessageAt
                                ? new Date(item.lastMessageAt).toLocaleTimeString(
                                    'en-US',
                                    {
                                        hour: 'numeric',
                                        minute: '2-digit',
                                    }
                                )
                                : ''}
                        </Text>
                    </View>

                    <Text
                        style={[
                            styles.lastMessage,
                            hasUnread && styles.unreadMessage,
                        ]}
                        numberOfLines={1}
                    >
                        {lastMessage}
                    </Text>

                    <View style={styles.bookingRow}>
                        <Text style={styles.bookingCode}>
                            {bookingCode}
                        </Text>

                        {isCompleted ? (
                            <Text style={styles.completedChip}>
                                {'  '}Completed
                            </Text>
                        ) : null}

                        {bookingDate ? (
                            <Text style={styles.bookingDate}>
                                {' • '}{bookingDate}
                            </Text>
                        ) : null}
                    </View>
                </View>

                {hasUnread ? (
                    <View style={styles.unreadBadge}>
                        <Text style={styles.unreadBadgeText}>
                            {unreadCount > 99 ? '99+' : unreadCount}
                        </Text>
                    </View>
                ) : (
                    <Ionicons
                        name="chevron-forward"
                        size={17}
                        color={Colors.textMuted}
                    />
                )}
            </TouchableOpacity>
        );
    };

    return (
        <SafeAreaView style={styles.safeArea} edges={['top']}>
            <StatusBar
                barStyle="light-content"
                backgroundColor={Colors.primary}
            />

            {/* HEADER */}
            <View style={styles.header}>
                <View style={styles.brandRow}>
                    <MaterialCommunityIcons
                        name="content-cut"
                        size={21}
                        color={Colors.accent}
                    />

                    <Text style={styles.brandTitle}>Trimly</Text>

                    <View style={styles.brandDot} />
                </View>

                <Text style={styles.headerTitle}>Messages</Text>
            </View>

            <View style={styles.container}>

                {/* SEARCH FIELD */}
                <View style={styles.searchContainer}>
                    <Ionicons
                        name="search-outline"
                        size={20}
                        color={Colors.textMuted}
                    />

                    <TextInput
                        style={styles.searchInput}
                        placeholder="Search conversations..."
                        placeholderTextColor={Colors.textMuted}
                        value={searchText}
                        onChangeText={setSearchText}
                        autoCapitalize="none"
                        autoCorrect={false}
                    />

                    {searchText.length > 0 && (
                        <TouchableOpacity
                            onPress={() => setSearchText('')}
                        >
                            <Ionicons
                                name="close-circle"
                                size={19}
                                color={Colors.textMuted}
                            />
                        </TouchableOpacity>
                    )}
                </View>

                {/* UPCOMING / COMPLETED TABS */}
                <View style={styles.tabRow}>
                    {[
                        { key: TAB_UPCOMING, label: 'Upcoming' },
                        { key: TAB_COMPLETED, label: 'Completed' },
                    ].map((tab) => {
                        const selected = activeTab === tab.key;
                        const unread = tabData[tab.key].unread;

                        return (
                            <TouchableOpacity
                                key={tab.key}
                                style={[
                                    styles.tabButton,
                                    selected && styles.tabButtonActive,
                                ]}
                                onPress={() => setActiveTab(tab.key)}
                                activeOpacity={0.8}
                            >
                                <Text
                                    style={[
                                        styles.tabText,
                                        selected && styles.tabTextActive,
                                    ]}
                                >
                                    {tab.label}
                                </Text>

                                {unread > 0 ? (
                                    <View style={styles.tabBadge}>
                                        <Text style={styles.tabBadgeText}>
                                            {unread > 99 ? '99+' : unread}
                                        </Text>
                                    </View>
                                ) : null}
                            </TouchableOpacity>
                        );
                    })}
                </View>

                {conversationsLoading && conversations.length === 0 ? (
                    <View style={styles.centerContent}>
                        <Text style={styles.emptyText}>
                            Loading conversations...
                        </Text>
                    </View>
                ) : chatError && conversations.length === 0 ? (
                    <TouchableOpacity
                        style={styles.centerContent}
                        onPress={fetchMyConversations}
                    >
                        <Text style={styles.errorText}>
                            {chatError}
                        </Text>

                        <Text style={styles.retryText}>
                            Tap to retry
                        </Text>
                    </TouchableOpacity>
                ) : filteredConversations.length === 0 ? (
                    <View style={styles.centerContent}>
                        <Ionicons
                            name="chatbubbles-outline"
                            size={42}
                            color={Colors.textMuted}
                        />

                        <Text style={styles.emptyTitle}>
                            {searchText.trim()
                                ? 'No matching conversations'
                                : activeTab === TAB_COMPLETED
                                    ? 'No completed conversations'
                                    : 'No upcoming conversations'}
                        </Text>

                        <Text style={styles.emptyText}>
                            {searchText.trim()
                                ? 'Try searching with another name or booking code.'
                                : activeTab === TAB_COMPLETED
                                    ? 'Conversations of completed bookings are kept here to read.'
                                    : 'Chats for your confirmed bookings will appear here.'}
                        </Text>
                    </View>
                ) : (
                    <FlatList
                        data={filteredConversations}
                        keyExtractor={(item) => item._id}
                        renderItem={renderConversation}
                        showsVerticalScrollIndicator={false}
                        contentContainerStyle={styles.listContent}
                        refreshing={conversationsLoading}
                        onRefresh={fetchMyConversations}
                        keyboardShouldPersistTaps="handled"
                    />
                )}
            </View>
        </SafeAreaView>
    );
}
const styles = StyleSheet.create({
    safeArea: {
        flex: 1,
        backgroundColor: Colors.primary,
    },

    header: {
        height: 65,
        paddingHorizontal: 18,
        backgroundColor: Colors.primary,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        borderBottomWidth: 1,
        borderBottomColor: Colors.borderDark,
    },

    brandRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },

    brandTitle: {
        color: Colors.white,
        fontSize: 19,
        fontWeight: '700',
        marginLeft: 7,
        fontFamily: 'serif',
    },

    brandDot: {
        width: 5,
        height: 5,
        borderRadius: 3,
        backgroundColor: Colors.accent,
        marginLeft: 5,
    },

    headerTitle: {
        color: Colors.accent,
        fontSize: 16,
        fontWeight: '700',
    },

    container: {
        flex: 1,
        backgroundColor: Colors.background,
    },

    searchContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.surface,
        borderWidth: 1,
        borderColor: Colors.border,
        borderRadius: 12,
        marginHorizontal: 14,
        marginTop: 14,
        marginBottom: 4,
        paddingHorizontal: 13,
        height: 46,
    },

    searchInput: {
        flex: 1,
        color: Colors.text,
        fontSize: 13,
        marginLeft: 10,
        paddingVertical: 0,
    },

    tabRow: {
        flexDirection: 'row',
        marginHorizontal: 14,
        marginTop: 10,
        padding: 4,
        borderRadius: 12,
        backgroundColor: Colors.surface,
        borderWidth: 1,
        borderColor: Colors.border,
    },

    tabButton: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 9,
        borderRadius: 9,
    },

    tabButtonActive: {
        backgroundColor: Colors.primary,
    },

    tabText: {
        color: Colors.textMuted,
        fontSize: 13,
        fontWeight: '700',
    },

    tabTextActive: {
        color: Colors.accent,
    },

    tabBadge: {
        minWidth: 18,
        height: 18,
        borderRadius: 9,
        paddingHorizontal: 5,
        backgroundColor: Colors.accent,
        alignItems: 'center',
        justifyContent: 'center',
    },

    tabBadgeText: {
        color: Colors.primary,
        fontSize: 10,
        fontWeight: '700',
    },

    completedChip: {
        color: Colors.textMuted,
        fontSize: 11,
        fontWeight: '700',
    },

    listContent: {
        paddingHorizontal: 14,
        paddingTop: 10,
        paddingBottom: 25,
    },

    conversationItem: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.surface,
        borderWidth: 1,
        borderColor: Colors.border,
        borderRadius: 14,
        padding: 13,
        marginBottom: 10,
    },

    avatar: {
        width: 48,
        height: 48,
        borderRadius: 24,
        borderWidth: 1.5,
        borderColor: Colors.accent,
    },

    avatarFallback: {
        width: 48,
        height: 48,
        borderRadius: 24,
        backgroundColor: Colors.surfaceDark,
        borderWidth: 1,
        borderColor: Colors.borderDark,
        alignItems: 'center',
        justifyContent: 'center',
    },

    conversationDetails: {
        flex: 1,
        marginLeft: 12,
        marginRight: 8,
    },

    nameRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 5,
    },

    name: {
        color: Colors.text,
        fontSize: 14,
        fontWeight: '700',
        flex: 1,
        marginRight: 8,
    },

    time: {
        color: Colors.textMuted,
        fontSize: 10,
    },

    lastMessage: {
        color: Colors.textSecondary,
        fontSize: 12,
        marginBottom: 5,
    },

    bookingRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },

    bookingCode: {
        color: Colors.secondary,
        fontSize: 10,
        fontWeight: '700',
    },

    bookingDate: {
        color: Colors.textMuted,
        fontSize: 10,
    },

    centerContent: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 30,
    },

    emptyTitle: {
        color: Colors.text,
        fontSize: 15,
        fontWeight: '700',
        marginTop: 12,
        marginBottom: 5,
    },

    emptyText: {
        color: Colors.textMuted,
        fontSize: 12,
        textAlign: 'center',
        marginTop: 7,
    },

    errorText: {
        color: Colors.error,
        fontSize: 13,
        textAlign: 'center',
    },

    retryText: {
        color: Colors.secondary,
        fontSize: 12,
        marginTop: 8,
    },
    unreadMessage: {
        color: Colors.text,
        fontWeight: '700',
    },

    unreadBadge: {
        minWidth: 20,
        height: 20,
        borderRadius: 10,
        backgroundColor: Colors.accent,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 5,
    },

    unreadBadgeText: {
        color: Colors.primary,
        fontSize: 10,
        fontWeight: '700',
    },
});
