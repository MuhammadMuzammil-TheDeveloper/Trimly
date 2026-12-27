import React, { useEffect, useMemo, useState } from 'react';

import { View, Text, Image, FlatList, TouchableOpacity, StatusBar } from 'react-native';
import { ScreenHeader } from '../../../components/ui/Surfaces';
import { SearchField, SegmentedTabs } from '../../../components/ui/Controls';
import { Feedback, feedbackStyles, readState } from '../../../components/ui/Feedback';
import { useThemedStyles } from '../../../theme/useTheme';
import useChatStore from '../../../store/useChatStore';
import useAuthStore from '../../../store/useAuthStore';
import { TAB_COMPLETED, TAB_UPCOMING, chatTab, matchesSearch, otherParticipant } from '../../../utils/chatRules';

// Tabs follow the backend chat rules in utils/chatRules.js.
const getTab = chatTab;

export default function ChatListScreen({ navigation }) {
    const [searchText, setSearchText] = useState('');
    const [activeTab, setActiveTab] = useState(TAB_UPCOMING);

    const { user } = useAuthStore();

    const {
        conversations,
        conversationsLoading,
        conversationsError,
        fetchMyConversations,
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

    // Live messages and status changes reach the store through useUnreadChats, which the tabs
    // keep mounted. Listening here as well would count every unread message twice.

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
        const me = user?._id || user?.id;

        return query ? tabItems.filter(item => matchesSearch(item, me, query)) : tabItems;
    }, [tabData, activeTab, searchText, user]);

    const handleOpenChat = (bookingId) => {
        navigation.navigate('ChatScreen', {
            bookingId,
        });
    };

    const styles = useThemedStyles(makeStyles);
    const feedback = useThemedStyles(feedbackStyles);
    const state = readState({
        loading: conversationsLoading, error: conversationsError,
        keepData: conversations.length > 0, empty: !filteredConversations.length,
    });
    const searching = !!searchText.trim();
    const completed = activeTab === TAB_COMPLETED;
    const tabs = [TAB_UPCOMING, TAB_COMPLETED].map(key => {
        const label = key === TAB_UPCOMING ? 'Upcoming' : 'Completed';
        const count = tabData[key].unread;
        return { key, label: count ? label + ' (' + badge(count) + ')' : label };
    });

    const renderConversation = ({ item }) => {
        const person = otherParticipant(item, user?._id || user?.id);
        const name = person?.name || 'User';
        const unread = item.unreadCount > 0;
        const booking = item.bookingId;
        const visit = [dateLabel(booking?.bookingDate), booking?.startTime].filter(Boolean).join(' · ');
        const message = item.lastMessage || (completed ? 'No messages' : 'Start a conversation');
        const time = dateLabel(item.lastMessageAt, true);
        return (
            <TouchableOpacity accessibilityRole="button" activeOpacity={0.8}
                accessibilityLabel={[name, unread && item.unreadCount + ' unread', message, time, visit,
                    completed && 'Read only'].filter(Boolean).join(', ')}
                style={styles.row} onPress={() => handleOpenChat(booking?._id)}>
                <Avatar name={name} uri={person?.profilePhoto} styles={styles} />
                <View style={styles.content}>
                    <View style={styles.heading}>
                        <Text style={styles.name} numberOfLines={1}>{name}</Text>
                        {!!time && <Text style={styles.meta}>{time}</Text>}
                    </View>
                    <View style={styles.heading}>
                        <Text style={[styles.message, unread && styles.bold]} numberOfLines={2}>{message}</Text>
                        {unread && <Text style={styles.badge}>{badge(item.unreadCount)}</Text>}
                    </View>
                    {!!visit && <Text style={styles.meta}>{visit}</Text>}
                </View>
            </TouchableOpacity>
        );
    };

    const failed = state === 'error' || state === 'stale';
    return (
        <View style={styles.page}>
            <StatusBar barStyle="light-content" backgroundColor={styles.chrome.backgroundColor} />
            <ScreenHeader title="Inbox">
                <SearchField value={searchText} onChangeText={setSearchText}
                    placeholder="Search by name or message" accessibilityLabel="Search conversations" />
            </ScreenHeader>
            <View style={styles.tabs}>
                <SegmentedTabs options={tabs} value={activeTab} onChange={setActiveTab} />
            </View>
            <FlatList data={filteredConversations} keyExtractor={item => item._id}
                renderItem={renderConversation} contentContainerStyle={styles.list}
                refreshing={conversationsLoading && conversations.length > 0}
                onRefresh={fetchMyConversations} keyboardShouldPersistTaps="handled"
                ListHeaderComponent={failed ? (
                    <Feedback state={state} styles={feedback} message={conversationsError}
                        title={state === 'stale' ? 'Inbox not refreshed' : 'Couldn’t load your inbox'}
                        action="Try again" onAction={fetchMyConversations} />
                ) : null}
                ListEmptyComponent={failed ? null : state === 'loading' ? (
                    <Feedback state="loading" styles={feedback} title="Loading conversations…" />
                ) : (
                    <Feedback state="empty" styles={feedback}
                        title={searching ? 'No matching conversations' : completed ? 'No completed conversations' : 'No upcoming conversations'}
                        message={searching ? 'Try another name or message.' : completed
                            ? 'You can read past conversations here.' : 'Chats appear here when a booking is confirmed.'} />
                )} />
        </View>
    );
}

const badge = count => count > 99 ? '99+' : String(count);

function dateLabel(value, clock = false) {
    if (!value) return '';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    return clock ? date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
        : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Karachi' });
}

function Avatar({ name, uri, styles }) {
    const [failed, setFailed] = useState(null);
    if (uri && failed !== uri) return <Image style={styles.avatar} source={{ uri }} onError={() => setFailed(uri)} />;
    return (
        <View style={styles.avatar}>
            <Text style={styles.initial}>{Array.from(name.trim())[0]?.toUpperCase()}</Text>
        </View>
    );
}

function makeStyles({ colors: c, typography: t, radius: r, spacing: p, minTouchSize, luxury }) {
    return {
        page: { flex: 1, backgroundColor: c.background },
        chrome: { backgroundColor: c.chrome },
        tabs: { padding: p.lg },
        list: { paddingHorizontal: p.lg, paddingTop: p.xs, paddingBottom: p.xl, gap: p.md },
        row: { ...luxury.panel, flexDirection: 'row', alignItems: 'center', gap: p.md, backgroundColor: luxury.paper,
            borderRadius: r.card, padding: p.md },
        avatar: { width: minTouchSize, height: minTouchSize, borderRadius: r.pill,
            backgroundColor: c.action, alignItems: 'center', justifyContent: 'center' },
        initial: { ...t.subheading, color: c.onAction },
        content: { flex: 1, gap: p.xs },
        heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: p.xs },
        name: { ...t.subheading, flexGrow: 1, flexBasis: '50%', color: c.onCard },
        meta: { ...t.caption, color: c.onCardMuted },
        message: { ...t.body, flex: 1, color: c.onCardMuted },
        bold: { ...t.label, color: c.onCard },
        badge: { ...t.caption, paddingHorizontal: p.sm, paddingVertical: 3, borderRadius: r.pill,
            color: c.onAction, backgroundColor: c.action, overflow: 'hidden' },
    };
}
