
import React, { useEffect, useState } from 'react';

import {
  View,
  Text,
  Image,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';

import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';

import Colors from '../../constants/Colors';
import useBarberStore from '../../store/useBarberStore';

const formatDate = (date) => {
  if (!date) return '';

  return new Date(date).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
};

// Reusable star rating
const StarRating = ({ rating, size = 16 }) => {
  return (
    <View style={styles.starsRow}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Ionicons
          key={star}
          name={star <= rating ? 'star' : 'star-outline'}
          size={size}
          color={Colors.textGold}
        />
      ))}
    </View>
  );
};

// Rating distribution row
const RatingBar = ({ stars, count, total }) => {
  const percentage =
    total > 0 ? (count / total) * 100 : 0;

  return (
    <View style={styles.ratingBarRow}>
      <Text style={styles.ratingBarLabel}>
        {stars}
      </Text>

      <Ionicons
        name="star"
        size={11}
        color={Colors.textGold}
      />

      <View style={styles.ratingBarBackground}>
        <View
          style={[
            styles.ratingBarFill,
            { width: `${percentage}%` },
          ]}
        />
      </View>

      <Text style={styles.ratingBarCount}>
        {count}
      </Text>
    </View>
  );
};

// Individual review card
const ReviewCard = ({ review }) => {
  const customer = review.customerId;

  const name = customer?.name || 'Customer';

  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join('')
    .toUpperCase();

  return (
    <View style={styles.reviewCard}>
      {/* Customer information */}
      <View style={styles.reviewHeader}>
        <View style={styles.customerInfo}>
          {customer?.profilePhoto ? (
            <Image
              source={{ uri: customer.profilePhoto }}
              style={styles.customerAvatar}
            />
          ) : (
            <View style={styles.customerAvatarFallback}>
              <Text style={styles.avatarInitials}>
                {initials}
              </Text>
            </View>
          )}

          <View style={styles.customerDetails}>
            <Text
              style={styles.customerName}
              numberOfLines={1}
            >
              {name}
            </Text>

            <Text style={styles.reviewDate}>
              {formatDate(review.createdAt)}
            </Text>
          </View>
        </View>

        <View style={styles.ratingBadge}>
          <Ionicons
            name="star"
            size={12}
            color={Colors.textGold}
          />

          <Text style={styles.ratingBadgeText}>
            {review.rating}.0
          </Text>
        </View>
      </View>

      {/* Stars */}
      <View style={styles.reviewStars}>
        <StarRating rating={review.rating} size={15} />
      </View>

      {/* Customer comment */}
      {review.comment ? (
        <Text style={styles.reviewComment}>
          {review.comment}
        </Text>
      ) : (
        <Text style={styles.noComment}>
          No written feedback provided.
        </Text>
      )}
    </View>
  );
};

export default function BarberReviewsScreen({ navigation }) {
  const {
    reviews,
    reviewsStats,
    reviewsTotal,
    reviewsPage,
    reviewsTotalPages,
    reviewsLoading,
    reviewsLoadingMore,
    reviewsError,
    fetchBarberReviews,
  } = useBarberStore();

  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    fetchBarberReviews(1, false);
  }, [fetchBarberReviews]);

  // Pull to refresh
  const onRefresh = async () => {
    setRefreshing(true);

    try {
      await fetchBarberReviews(1, false);
    } finally {
      setRefreshing(false);
    }
  };

  // Load next page
  const loadMoreReviews = () => {
    if (
      reviewsLoadingMore ||
      reviewsPage >= reviewsTotalPages
    ) {
      return;
    }

    fetchBarberReviews(reviewsPage + 1, true);
  };

  const averageRating = Number(
    reviewsStats?.averageRating || 0
  ).toFixed(1);

  const totalRatings = reviewsStats?.totalRatings || 0;

  const ratingDistribution = [
    { stars: 5, count: reviewsStats?.fiveStar || 0 },
    { stars: 4, count: reviewsStats?.fourStar || 0 },
    { stars: 3, count: reviewsStats?.threeStar || 0 },
    { stars: 2, count: reviewsStats?.twoStar || 0 },
    { stars: 1, count: reviewsStats?.oneStar || 0 },
  ];

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar
        barStyle="light-content"
        backgroundColor={Colors.primary}
      />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backButton}
          activeOpacity={0.8}
        >
          <Ionicons
            name="arrow-back"
            size={21}
            color={Colors.white}
          />
        </TouchableOpacity>

        <View style={styles.headerTitleContainer}>
          <Text style={styles.headerTitle}>
            Customer Reviews
          </Text>

          <Text style={styles.headerSubtitle}>
            What customers say about your service
          </Text>
        </View>

        <View style={styles.headerIcon}>
          <Ionicons
            name="star-outline"
            size={21}
            color={Colors.textGold}
          />
        </View>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={Colors.secondary}
            colors={[Colors.secondary]}
          />
        }
      >
        {/* Loading */}
        {reviewsLoading && reviews.length === 0 ? (
          <ActivityIndicator
            size="large"
            color={Colors.secondary}
            style={{ marginTop: 80 }}
          />
        ) : reviewsError && reviews.length === 0 ? (
          /* Error */
          <View style={styles.emptyCard}>
            <MaterialCommunityIcons
              name="alert-circle-outline"
              size={35}
              color="#B33A3A"
            />

            <Text style={styles.emptyTitle}>
              Unable to load reviews
            </Text>

            <Text style={styles.emptySub}>
              {reviewsError}
            </Text>

            <TouchableOpacity
              style={styles.retryButton}
              onPress={() => fetchBarberReviews(1, false)}
            >
              <Text style={styles.retryButtonText}>
                Try again
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            {/* Rating Summary */}
            <Text style={styles.sectionHeading}>
              RATING OVERVIEW
            </Text>

            <View style={styles.summaryCard}>
              <View style={styles.summaryTop}>
                <View style={styles.averageContainer}>
                  <Text style={styles.averageRating}>
                    {averageRating}
                  </Text>

                  <StarRating
                    rating={Math.round(Number(averageRating))}
                    size={18}
                  />

                  <Text style={styles.totalReviews}>
                    {totalRatings}{' '}
                    {totalRatings === 1 ? 'Review' : 'Reviews'}
                  </Text>
                </View>

                <View style={styles.summaryDivider} />

                <View style={styles.distributionContainer}>
                  {ratingDistribution.map((item) => (
                    <RatingBar
                      key={item.stars}
                      stars={item.stars}
                      count={item.count}
                      total={totalRatings}
                    />
                  ))}
                </View>
              </View>
            </View>

            {/* Reviews List */}
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionHeading}>
                ALL REVIEWS
              </Text>

              <Text style={styles.reviewCount}>
                {reviewsTotal} total
              </Text>
            </View>

            {reviews.length > 0 ? (
              <>
                {reviews.map((review) => (
                  <ReviewCard
                    key={review._id}
                    review={review}
                  />
                ))}

                {/* Pagination */}
                {reviewsPage < reviewsTotalPages && (
                  <TouchableOpacity
                    style={styles.loadMoreButton}
                    activeOpacity={0.85}
                    onPress={loadMoreReviews}
                    disabled={reviewsLoadingMore}
                  >
                    {reviewsLoadingMore ? (
                      <ActivityIndicator
                        color={Colors.primary}
                        size="small"
                      />
                    ) : (
                      <>
                        <Text style={styles.loadMoreText}>
                          Load more reviews
                        </Text>

                        <Ionicons
                          name="chevron-down"
                          size={16}
                          color={Colors.primary}
                        />
                      </>
                    )}
                  </TouchableOpacity>
                )}
              </>
            ) : (
              <View style={styles.emptyCard}>
                <MaterialCommunityIcons
                  name="star-outline"
                  size={38}
                  color={Colors.textMuted}
                />

                <Text style={styles.emptyTitle}>
                  No reviews yet
                </Text>

                <Text style={styles.emptySub}>
                  Customer reviews will appear here
                  after they rate your services.
                </Text>
              </View>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.primary,
  },

  // Header
  header: {
    height: 68,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.primary,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderDark,
  },

  backButton: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: Colors.surfaceDark,
    alignItems: 'center',
    justifyContent: 'center',
  },

  headerTitleContainer: {
    flex: 1,
    marginLeft: 12,
  },

  headerTitle: {
    color: Colors.white,
    fontSize: 17,
    fontWeight: '800',
  },

  headerSubtitle: {
    color: Colors.textMuted,
    fontSize: 10,
    marginTop: 3,
  },

  headerIcon: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: Colors.surfaceDark,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Body
  scrollView: {
    flex: 1,
    backgroundColor: Colors.background,
  },

  scrollContent: {
    paddingHorizontal: 15,
    paddingTop: 20,
    paddingBottom: 35,
  },

  // Section headings
  sectionHeading: {
    color: Colors.textSecondary,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
  },

  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 25,
    marginBottom: 12,
  },

  reviewCount: {
    color: Colors.textMuted,
    fontSize: 11,
  },

  // Summary
  summaryCard: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 18,
    padding: 17,
    marginTop: 12,
    elevation: 2,
  },

  summaryTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  averageContainer: {
    width: '38%',
    alignItems: 'center',
    justifyContent: 'center',
  },

  averageRating: {
    color: Colors.textGold,
    fontSize: 43,
    fontWeight: '800',
  },

  starsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },

  totalReviews: {
    color: Colors.textSecondary,
    fontSize: 10,
    marginTop: 7,
  },

  summaryDivider: {
    width: 1,
    height: 115,
    backgroundColor: Colors.border,
    marginHorizontal: 12,
  },

  distributionContainer: {
    flex: 1,
    gap: 9,
  },

  ratingBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },

  ratingBarLabel: {
    color: Colors.text,
    fontSize: 10,
    fontWeight: '700',
    width: 10,
  },

  ratingBarBackground: {
    flex: 1,
    height: 7,
    backgroundColor: Colors.surfaceSecondary,
    borderRadius: 10,
    overflow: 'hidden',
  },

  ratingBarFill: {
    height: '100%',
    backgroundColor: Colors.textGold,
    borderRadius: 10,
  },

  ratingBarCount: {
    color: Colors.textMuted,
    fontSize: 10,
    width: 17,
    textAlign: 'right',
  },

  // Review card
  reviewCard: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 17,
    padding: 15,
    marginBottom: 12,
    elevation: 2,
  },

  reviewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },

  customerInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },

  customerAvatar: {
    width: 43,
    height: 43,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: Colors.border,
  },

  customerAvatarFallback: {
    width: 43,
    height: 43,
    borderRadius: 22,
    backgroundColor: Colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },

  avatarInitials: {
    color: Colors.textGold,
    fontSize: 14,
    fontWeight: '800',
  },

  customerDetails: {
    flex: 1,
    marginLeft: 10,
  },

  customerName: {
    color: Colors.text,
    fontSize: 13,
    fontWeight: '800',
  },

  reviewDate: {
    color: Colors.textMuted,
    fontSize: 10,
    marginTop: 4,
  },

  ratingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },

  ratingBadgeText: {
    color: Colors.textGold,
    fontSize: 11,
    fontWeight: '800',
  },

  reviewStars: {
    marginTop: 13,
  },

  reviewComment: {
    color: Colors.textSecondary,
    fontSize: 12,
    lineHeight: 20,
    marginTop: 10,
  },

  noComment: {
    color: Colors.textMuted,
    fontSize: 11,
    fontStyle: 'italic',
    marginTop: 10,
  },

  // Pagination
  loadMoreButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: Colors.accent,
    borderRadius: 13,
    paddingVertical: 14,
    marginTop: 5,
  },

  loadMoreText: {
    color: Colors.primary,
    fontSize: 13,
    fontWeight: '800',
  },

  // Empty state
  emptyCard: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 17,
    padding: 25,
    alignItems: 'center',
    marginTop: 15,
  },

  emptyTitle: {
    color: Colors.text,
    fontSize: 15,
    fontWeight: '800',
    marginTop: 12,
  },

  emptySub: {
    color: Colors.textSecondary,
    fontSize: 11,
    textAlign: 'center',
    lineHeight: 18,
    marginTop: 6,
  },

  retryButton: {
    backgroundColor: Colors.accent,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
    marginTop: 15,
  },

  retryButtonText: {
    color: Colors.primary,
    fontSize: 12,
    fontWeight: '800',
  },
});
