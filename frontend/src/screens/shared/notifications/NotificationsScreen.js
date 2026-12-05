
import React, { useCallback, useEffect } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import useNotificationStore from '../../../store/useNotificationStore';
import Colors from '../../../constants/Colors';

const NotificationsScreen = ({ navigation }) => {
  const {
    notifications,
    unreadCount,
    notificationsLoading,
    notificationsRefreshing,
    loadingMore,
    notificationError,
    fetchNotifications,
    fetchUnreadCount,
    refreshNotifications,
    loadMoreNotifications,
    markAsRead,
    markAllAsRead,
  } = useNotificationStore();

  useEffect(() => {
    fetchNotifications(1, false);
    fetchUnreadCount();
  }, []);

  const handleNotificationPress = async (item) => {
    if (!item.isRead) {
      await markAsRead(item._id);
    }

    // Booking navigation will be connected after
    // confirming the booking detail route.
  };

  const handleMarkAllAsRead = async () => {
    await markAllAsRead();
  };

  const renderNotification = ({ item }) => (
    <TouchableOpacity
      style={[
        styles.notificationCard,
        !item.isRead && styles.unreadCard,
      ]}
      activeOpacity={0.75}
      onPress={() => handleNotificationPress(item)}
    >
      <View style={styles.iconContainer}>
        <Ionicons
          name={
            item.type === 'BOOKING_CONFIRMED'
              ? 'checkmark-circle-outline'
              : 'notifications-outline'
          }
          size={25}
          color={Colors.accent}
        />
      </View>

      <View style={styles.notificationContent}>
        <View style={styles.titleRow}>
          <Text style={styles.notificationTitle}>
            {item.title}
          </Text>

          {!item.isRead && <View style={styles.unreadDot} />}
        </View>

        <Text style={styles.notificationMessage}>
          {item.message}
        </Text>

        <Text style={styles.notificationDate}>
          {new Date(item.createdAt).toLocaleString()}
        </Text>
      </View>
    </TouchableOpacity>
  );

  const renderFooter = () => {
    if (!loadingMore) return null;

    return (
      <ActivityIndicator
        size="small"
        color={Colors.accent}
        style={styles.footerLoader}
      />
    );
  };

  if (notificationsLoading && notifications.length === 0) {
    return (
      <View style={styles.centerContainer}>
        <ActivityIndicator size="large" color={Colors.accent} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Notifications</Text>

        {unreadCount > 0 && (
          <TouchableOpacity onPress={handleMarkAllAsRead}>
            <Text style={styles.markAllText}>Mark all as read</Text>
          </TouchableOpacity>
        )}
      </View>

      {notificationError && notifications.length === 0 ? (
        <View style={styles.centerContainer}>
          <Text style={styles.errorText}>{notificationError}</Text>

          <TouchableOpacity
            onPress={() => fetchNotifications(1, false)}
          >
            <Text style={styles.retryText}>Try Again</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={notifications}
          keyExtractor={(item) => item._id}
          renderItem={renderNotification}
          contentContainerStyle={
            notifications.length === 0
              ? styles.emptyList
              : styles.listContent
          }
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={notificationsRefreshing}
              onRefresh={refreshNotifications}
              tintColor={Colors.accent}
            />
          }
          onEndReached={loadMoreNotifications}
          onEndReachedThreshold={0.4}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Ionicons
                name="notifications-off-outline"
                size={55}
                color={Colors.textMuted}
              />

              <Text style={styles.emptyTitle}>
                No notifications yet
              </Text>

              <Text style={styles.emptyMessage}>
                Your booking updates and reminders will appear here.
              </Text>
            </View>
          }
          ListFooterComponent={renderFooter}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.primary,
  },

  header: {
    paddingHorizontal: 20,
    paddingTop: 55,
    paddingBottom: 18,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderDark,
  },

  headerTitle: {
    fontSize: 23,
    fontWeight: '700',
    color: Colors.text,
  },

  markAllText: {
    color: Colors.accent,
    fontSize: 12,
    fontWeight: '600',
  },

  listContent: {
    padding: 16,
    paddingBottom: 25,
  },

  notificationCard: {
    flexDirection: 'row',
    padding: 15,
    marginBottom: 12,
    borderRadius: 12,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderDark,
  },

  unreadCard: {
    borderColor: Colors.accent,
    backgroundColor: '#211C17',
  },

  iconContainer: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#30251A',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },

  notificationContent: {
    flex: 1,
  },

  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  notificationTitle: {
    color: Colors.text,
    fontSize: 14,
    fontWeight: '700',
    flex: 1,
  },

  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.accent,
    marginLeft: 8,
  },

  notificationMessage: {
    color: Colors.textMuted,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 6,
  },

  notificationDate: {
    color: Colors.textMuted,
    fontSize: 10,
    marginTop: 9,
  },

  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 25,
  },

  emptyList: {
    flexGrow: 1,
    justifyContent: 'center',
  },

  emptyContainer: {
    alignItems: 'center',
    paddingHorizontal: 30,
  },

  emptyTitle: {
    color: Colors.text,
    fontSize: 17,
    fontWeight: '700',
    marginTop: 15,
  },

  emptyMessage: {
    color: Colors.textMuted,
    fontSize: 13,
    textAlign: 'center',
    marginTop: 7,
    lineHeight: 20,
  },

  errorText: {
    color: '#E57373',
    textAlign: 'center',
    fontSize: 13,
  },

  retryText: {
    color: Colors.accent,
    marginTop: 12,
    fontWeight: '600',
  },

  footerLoader: {
    paddingVertical: 15,
  },
});

export default NotificationsScreen;
