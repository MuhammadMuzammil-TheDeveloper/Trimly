
import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  ActivityIndicator,
  RefreshControl,
  StatusBar,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';

import Colors from '../../constants/Colors';
import useAuthStore from '../../store/useAuthStore';
import useOwnerHub from './Hub/useOwnerHub';
import SalonSwitcher from '../../components/Owner/SalonSwitcher';

const formatTime = (value) => {
  if (!value) return 'Time unavailable';

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return value;

  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
};

const getStatusStyle = (status) => {
  const normalized = String(status || '').toUpperCase();

  if (normalized === 'CONFIRMED' || normalized === 'ACCEPTED') {
    return {
      backgroundColor: '#E5F3EA',
      color: Colors.success,
    };
  }

  if (normalized === 'PENDING') {
    return {
      backgroundColor: '#FFF2D9',
      color: '#B47B21',
    };
  }

  if (normalized === 'COMPLETED') {
    return {
      backgroundColor: '#E8E0D5',
      color: Colors.textSecondary,
    };
  }

  if (normalized === 'CANCELLED' || normalized === 'REJECTED') {
    return {
      backgroundColor: '#FCE8E6',
      color: Colors.error,
    };
  }

  return {
    backgroundColor: Colors.surfaceSecondary,
    color: Colors.textSecondary,
  };
};

const getCustomerName = (booking) =>
  booking.customer?.name ||
  booking.customerName ||
  'Customer';

const getBarberName = (booking) =>
  booking.barber?.name ||
  booking.barberName ||
  'Barber not assigned';

const getServiceName = (booking) => {
  if (booking.serviceName) return booking.serviceName;

  if (Array.isArray(booking.services)) {
    return booking.services
      .map((service) => service.name || service.title)
      .filter(Boolean)
      .join(', ');
  }

  return 'Service details unavailable';
};

const SectionHeader = ({ title, action, onPress }) => (
  <View style={styles.sectionHeader}>
    <Text style={styles.sectionTitle}>{title}</Text>

    {action ? (
      <Pressable onPress={onPress} style={styles.sectionAction}>
        <Text style={styles.sectionActionText}>{action}</Text>
        <Ionicons
          name="chevron-forward"
          size={14}
          color={Colors.secondary}
        />
      </Pressable>
    ) : null}
  </View>
);

const LoadingState = () => (
  <View style={styles.stateContainer}>
    <ActivityIndicator size="small" color={Colors.secondary} />
    <Text style={styles.stateText}>Loading...</Text>
  </View>
);

const EmptyState = ({ icon, title, description }) => (
  <View style={styles.emptyState}>
    <View style={styles.emptyIcon}>
      <Ionicons name={icon} size={25} color={Colors.secondary} />
    </View>

    <Text style={styles.emptyTitle}>{title}</Text>
    <Text style={styles.emptyDescription}>{description}</Text>
  </View>
);

const ErrorState = ({ message, onRetry }) => (
  <View style={styles.errorState}>
    <Ionicons
      name="alert-circle-outline"
      size={22}
      color={Colors.error}
    />

    <Text style={styles.errorText}>{message}</Text>

    <Pressable onPress={onRetry}>
      <Text style={styles.retryText}>Retry</Text>
    </Pressable>
  </View>
);

const OwnerHubScreen = () => {
  const user = useAuthStore((state) => state.user);
  const navigation = useNavigation();

  const {
    schedule,
    reviews,
    scheduleLoading,
    reviewsLoading,
    scheduleConfigured,
    reviewsConfigured,
    reviewSalon,
    scheduleError,
    reviewsError,
    refreshing,
    refresh,
    retrySchedule,
    retryReviews,
    salons,
    activeId,
    activeName,
    salonsLoading,
    salonsError,
    selectSalon,
    reloadSalons,
  } = useOwnerHub();
  const [switching, setSwitching] = useState(false);

  const ownerName =
    user?.name ||
    user?.firstName ||
    'Owner';

  // The salon every owner screen works on. With several, the owner picks one.
  const several = salons.length > 1;
  let salonName = activeName;
  if (!salonName) {
    if (salonsLoading) salonName = 'Loading your salon';
    else if (salonsError) salonName = 'Your salons could not be loaded';
    else if (several) salonName = 'Choose a salon';
    else salonName = 'No approved salon yet';
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar
        barStyle="light-content"
        backgroundColor={Colors.backgroundDark}
      />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refresh}
            tintColor={Colors.secondary}
            colors={[Colors.secondary]}
          />
        }
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerTop}>
            <Text style={styles.brand}>Trimly</Text>

            <View style={styles.headerRight}>
              <Pressable accessibilityLabel="Notifications" onPress={() => navigation.navigate('Notifications')} style={styles.headerIcon}>
                <Ionicons
                  name="notifications-outline"
                  size={21}
                  color={Colors.white}
                />
              </Pressable>

              <View style={styles.ownerAvatar}>
                <Text style={styles.ownerAvatarText}>
                  {ownerName.charAt(0).toUpperCase()}
                </Text>
              </View>
            </View>
          </View>

          <Text style={styles.welcomeText}>Welcome back,</Text>
          <Text style={styles.ownerName}>{ownerName}</Text>

          <Pressable
            style={styles.salonPill}
            disabled={!several && !salonsError}
            onPress={salonsError ? reloadSalons : () => setSwitching(true)}
            accessibilityRole={several || salonsError ? 'button' : 'text'}
            accessibilityLabel={salonsError ? `${salonName}. Try again` : several ? `Change salon. Now: ${salonName}` : salonName}
          >
            <View style={styles.onlineDot} />
            <Text style={styles.salonName} numberOfLines={1}>
              {salonName}
            </Text>
            {(several || !!salonsError) && (
              <Ionicons
                name={salonsError ? 'refresh' : 'chevron-down'}
                size={15}
                color={Colors.accent}
              />
            )}
          </Pressable>

          <Pressable
            style={styles.analyticsLink}
            onPress={() => navigation.navigate('OwnerAnalytics')}
          >
            <Ionicons name="stats-chart-outline" size={16} color={Colors.accent} />
            <Text style={styles.analyticsLinkText}>Salon statistics</Text>
            <Ionicons name="chevron-forward" size={14} color={Colors.accent} />
          </Pressable>
        </View>

        <SalonSwitcher visible={switching} salons={salons} activeId={activeId} onSelect={selectSalon}
          onClose={() => setSwitching(false)} />

        {/* P4-39: quieter upcoming days and suggested discounts */}
        <Pressable
          style={styles.quietCard}
          accessibilityRole="button"
          onPress={() => navigation.navigate('OwnerDiscountSuggestions')}
        >
          <View style={styles.quietIcon}>
            <Ionicons name="pricetag-outline" size={20} color={Colors.secondary} />
          </View>
          <View style={styles.quietText}>
            <Text style={styles.quietTitle}>Quiet days ahead</Text>
            <Text style={styles.quietSubtitle}>See less busy days and decide on a discount.</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
        </Pressable>

        {/* Barbers' requests to change their working hours */}
        <Pressable
          style={styles.quietCard}
          accessibilityRole="button"
          onPress={() => navigation.navigate('OwnerScheduleRequests')}
        >
          <View style={styles.quietIcon}>
            <Ionicons name="calendar-outline" size={20} color={Colors.secondary} />
          </View>
          <View style={styles.quietText}>
            <Text style={styles.quietTitle}>Schedule requests</Text>
            <Text style={styles.quietSubtitle}>Approve or reject barbers' schedule changes.</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={Colors.textSecondary} />
        </Pressable>

        {/* Today's Schedule */}
        <View style={styles.section}>
          <SectionHeader title="Today's Schedule" />

          {scheduleLoading ? (
            <LoadingState />
          ) : scheduleError ? (
            <ErrorState
              message={scheduleError}
              onRetry={retrySchedule}
            />
          ) : !scheduleConfigured ? (
            <EmptyState
              icon="calendar-outline"
              title="Today's schedule is not available yet"
              description="Appointments for today cannot be shown in the app yet. Customers' bookings still reach your barbers as normal."
            />
          ) : schedule.length === 0 ? (
            <EmptyState
              icon="calendar-clear-outline"
              title="No appointments today"
              description="There are no appointments scheduled for today."
            />
          ) : (
            <View style={styles.list}>
              {schedule.map((booking, index) => {
                const statusStyle = getStatusStyle(booking.status);

                return (
                  <View
                    key={booking._id || booking.id || index}
                    style={styles.bookingCard}
                  >
                    <View style={styles.bookingTop}>
                      <Text style={styles.bookingTime}>
                        {formatTime(
                          booking.startTime ||
                          booking.dateTime ||
                          booking.startAt
                        )}
                      </Text>

                      <View
                        style={[
                          styles.statusPill,
                          { backgroundColor: statusStyle.backgroundColor },
                        ]}
                      >
                        <Text
                          style={[
                            styles.statusText,
                            { color: statusStyle.color },
                          ]}
                        >
                          {booking.status || 'Unknown'}
                        </Text>
                      </View>
                    </View>

                    <Text style={styles.customerName}>
                      {getCustomerName(booking)}
                    </Text>

                    <Text style={styles.serviceName} numberOfLines={1}>
                      {getServiceName(booking)}
                    </Text>

                    <View style={styles.bookingDivider} />

                    <View style={styles.bookingFooter}>
                      <View style={styles.bookingMeta}>
                        <Ionicons
                          name="person-outline"
                          size={13}
                          color={Colors.textMuted}
                        />
                        <Text style={styles.bookingMetaText}>
                          {getBarberName(booking)}
                        </Text>
                      </View>

                      {booking.chair?.name || booking.chairName ? (
                        <Text style={styles.chairText}>
                          {booking.chair?.name || booking.chairName}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </View>

        {/* Reviews */}
        <View style={styles.section}>
          <SectionHeader
            title="Recent Reviews"
            action={reviewsConfigured ? 'View all' : 'Select salon'}
            onPress={() => navigation.navigate('OwnerReviews')}
          />

          {!!reviewSalon && <Text style={styles.reviewScope}>{reviewSalon}</Text>}
          {reviewsLoading ? (
            <LoadingState />
          ) : reviewsError ? (
            <ErrorState
              message={reviewsError}
              onRetry={retryReviews}
            />
          ) : !reviewsConfigured ? (
            <EmptyState
              icon="star-outline"
              title="Choose a salon"
              description="Select an approved salon to see its customer reviews."
            />
          ) : reviews.length === 0 ? (
            <EmptyState
              icon="chatbubble-ellipses-outline"
              title="No reviews yet"
              description="Customer feedback will appear here when your salon receives reviews."
            />
          ) : (
            <View style={styles.list}>
              {reviews.map((review, index) => (
                <View
                  key={review._id || review.id || index}
                  style={styles.reviewCard}
                >
                  <View style={styles.reviewTop}>
                    <View style={styles.reviewAvatar}>
                      <Text style={styles.reviewAvatarText}>
                        {getCustomerName(review).charAt(0).toUpperCase()}
                      </Text>
                    </View>

                    <View style={styles.reviewCustomer}>
                      <Text style={styles.reviewName}>
                        {getCustomerName(review)}
                      </Text>

                      <Text style={styles.reviewDate}>
                        {review.createdAt
                          ? new Date(review.createdAt).toLocaleDateString()
                          : ''}
                      </Text>
                    </View>

                    <View style={styles.rating}>
                      <Ionicons
                        name="star"
                        size={13}
                        color={Colors.secondary}
                      />
                      <Text style={styles.ratingText}>
                        {review.rating ?? '—'}
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.reviewComment}>
                    {review.comment || review.review || 'No written feedback.'}
                  </Text>

                  {review.barber?.name || review.barberName ? (
                    <Text style={styles.reviewBarber}>
                      For {review.barber?.name || review.barberName}
                    </Text>
                  ) : null}
                </View>
              ))}
            </View>
          )}
        </View>

        <Text style={styles.footer}>TRIMLY · SALON OWNER</Text>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollContent: {
    paddingBottom: 35,
  },
  header: {
    backgroundColor: Colors.backgroundDark,
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 25,
  },
  headerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 22,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerIcon: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ownerAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.surfaceDarkSecondary,
    borderWidth: 1,
    borderColor: Colors.secondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ownerAvatarText: {
    color: Colors.accent,
    fontSize: 13,
    fontWeight: '700',
  },
  welcomeText: {
    color: Colors.textMuted,
    fontSize: 12,
  },
  ownerName: {
    color: Colors.white,
    fontSize: 25,
    fontWeight: '700',
    marginTop: 3,
  },
  salonPill: {
    alignSelf: 'flex-start',
    maxWidth: '85%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: Colors.surfaceDarkSecondary,
    borderRadius: 20,
    paddingHorizontal: 12,
    minHeight: 40,
    marginTop: 13,
  },
  quietCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 17,
    marginTop: 16,
    padding: 14,
    minHeight: 64,
    borderRadius: 16,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  quietIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F4EBDD',
  },
  quietText: { flex: 1 },
  quietTitle: { fontSize: 15, fontWeight: '700', color: Colors.text },
  quietSubtitle: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  analyticsLink: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: Colors.surfaceDarkSecondary,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 10,
  },
  analyticsLinkText: {
    color: Colors.accent,
    fontSize: 13,
    fontWeight: '600',
  },
  onlineDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.accent,
  },
  brand: {
    color: Colors.white,
    fontSize: 20,
    fontWeight: '700',
    fontFamily: 'serif',
  },
  salonName: {
    color: Colors.textLight,
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
  },
  section: {
    marginTop: 23,
    paddingHorizontal: 17,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 13,
  },
  sectionTitle: {
    color: Colors.text,
    fontSize: 17,
    fontWeight: '700',
  },
  sectionAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  sectionActionText: {
    color: Colors.secondary,
    fontSize: 11,
    fontWeight: '700',
  },
  stateContainer: {
    minHeight: 110,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
  },
  stateText: {
    color: Colors.textMuted,
    fontSize: 12,
  },
  emptyState: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 15,
    paddingHorizontal: 20,
    paddingVertical: 23,
    alignItems: 'center',
  },
  emptyIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 11,
  },
  emptyTitle: {
    color: Colors.text,
    fontSize: 14,
    fontWeight: '700',
  },
  emptyDescription: {
    color: Colors.textSecondary,
    fontSize: 11,
    lineHeight: 17,
    textAlign: 'center',
    marginTop: 6,
  },
  errorState: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 15,
    padding: 17,
    alignItems: 'center',
    gap: 9,
  },
  errorText: {
    color: Colors.textSecondary,
    fontSize: 12,
    textAlign: 'center',
  },
  retryText: {
    color: Colors.secondary,
    fontSize: 12,
    fontWeight: '700',
  },
  list: {
    gap: 11,
  },
  bookingCard: {
    backgroundColor: Colors.surface,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 15,
  },
  bookingTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  bookingTime: {
    color: Colors.secondary,
    fontSize: 12,
    fontWeight: '700',
  },
  statusPill: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  statusText: {
    fontSize: 9,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  customerName: {
    color: Colors.text,
    fontSize: 15,
    fontWeight: '700',
    marginTop: 12,
  },
  serviceName: {
    color: Colors.textSecondary,
    fontSize: 11,
    marginTop: 4,
  },
  bookingDivider: {
    height: 1,
    backgroundColor: Colors.background,
    marginVertical: 12,
  },
  bookingFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  bookingMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  bookingMetaText: {
    color: Colors.textSecondary,
    fontSize: 10,
  },
  chairText: {
    color: Colors.textMuted,
    fontSize: 10,
  },
  reviewScope: { marginBottom: 10, color: Colors.textSecondary, fontSize: 13 },
  reviewCard: {
    backgroundColor: Colors.surface,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 15,
  },
  reviewTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  reviewAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reviewAvatarText: {
    color: Colors.secondary,
    fontSize: 13,
    fontWeight: '700',
  },
  reviewCustomer: {
    flex: 1,
    marginLeft: 10,
  },
  reviewName: {
    color: Colors.text,
    fontSize: 12,
    fontWeight: '700',
  },
  reviewDate: {
    color: Colors.textMuted,
    fontSize: 10,
    marginTop: 3,
  },
  rating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFF5E5',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  ratingText: {
    color: Colors.text,
    fontSize: 11,
    fontWeight: '700',
  },
  reviewComment: {
    color: Colors.textSecondary,
    fontSize: 12,
    lineHeight: 19,
    marginTop: 13,
  },
  reviewBarber: {
    color: Colors.textMuted,
    fontSize: 10,
    marginTop: 9,
  },
  footer: {
    color: Colors.textMuted,
    fontSize: 9,
    letterSpacing: 1.5,
    textAlign: 'center',
    marginTop: 28,
  },
});

export default OwnerHubScreen;
