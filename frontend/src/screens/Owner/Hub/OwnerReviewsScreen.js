
import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  ScrollView,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Colors from '../../../constants/Colors';

import useFeedbackAlert from '../../../hooks/useFeedbackAlert';
import { ReviewPager } from '../../../components/shared/ReviewList';
import { reviewDate } from '../../../services/reviewService';

const FILTERS = ['All', 'Replied', 'Unreplied'];

// Why reviews cannot be shown: the salon a feedback alert named, where no other salon is offered in its place, or
// an account that is not an owner any more.
const PENDING = {
  unavailable: { title: 'Feedback not available', action: 'Check again',
    text: "This salon's feedback is not available on your account right now." },
  noAccess: { title: 'Reviews not available', action: 'Go back',
    text: 'Your account cannot open salon reviews right now.' },
  failed: { title: "Couldn't open this feedback", action: 'Try again',
    text: 'We could not check your salons. Check your connection and try again.' },
};

const LOOKUP = {
  looking: () => 'Looking for the related review...',
  here: () => 'A related review is highlighted in the list.',
  found: page => 'A related review is on page ' + page + '.',
  missing: () => 'We could not locate the related review in the recent reviews we checked.',
  failed: () => 'We could not finish looking for the related review.',
};

function OwnerReviewsScreen({ navigation, route }) {
  const { salon, page: list, alert, pending } = useFeedbackAlert(navigation, route);
  const { reviews, stats, page, pages, change, reload, loading, error } = list;
  const checking = pending?.phase === 'checking';
  return (
    <ReviewContent key={salon.branchId} salon={salon} stats={stats} reviews={reviews} page={page}
      loading={checking || (!pending && (salon.loading || loading))} error={salon.error || error}
      alert={alert} notice={checking ? null : PENDING[pending?.phase]} onNotice={pending?.retry ?? (() => navigation.goBack())}
      onBack={() => navigation.goBack()} onRetry={salon.error ? salon.load : reload}
      onRefresh={reload} pager={<ReviewPager page={page} pages={pages} change={change} />} />
  );
}

const ReviewContent = ({
  salon, stats, pager, page = 1,
  reviews = [],
  loading = false,
  error = null,
  onBack,
  onRetry,
  onRefresh,
  onReply,
  replying = false,
  alert = null,
  notice = null,
  onNotice,
}) => {
  const list = useRef(null);
  const [activeFilter, setActiveFilter] = useState('All');
  const [selectedReview, setSelectedReview] = useState(null);
  const [replyText, setReplyText] = useState('');

  const filteredReviews = useMemo(() => {
    if (activeFilter === 'Replied') {
      return reviews.filter((review) => Boolean(review.ownerReply));
    }

    if (activeFilter === 'Unreplied') {
      return reviews.filter((review) => !review.ownerReply);
    }

    return reviews;
  }, [reviews, activeFilter]);

  // The server calculates ratings across all pages.
  const averageRating = Number.isFinite(stats?.averageRating) && stats.totalRatings > 0
    ? Number(stats.averageRating.toFixed(2)) : null;

  const openReply = (review) => {
    setSelectedReview(review);
    setReplyText(review.ownerReply || '');
  };

  const closeReply = () => {
    if (replying) return;

    setSelectedReview(null);
    setReplyText('');
  };

  const submitReply = () => {
    if (!selectedReview || !replyText.trim() || replying) return;

    if (!onReply) {
      Alert.alert(
        'Not connected yet',
        'The review reply service is not configured yet.'
      );
      return;
    }

    onReply(selectedReview, replyText.trim());
  };

  const renderStars = (rating) => (
    <View style={styles.stars}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Ionicons
          key={star}
          name={star <= Number(rating) ? 'star' : 'star-outline'}
          size={14}
          color={Colors.secondary}
        />
      ))}
    </View>
  );

  // Plain elements, so the alert scrolls with the list and never crowds a small screen or large text.
  const renderAlert = () => {
    const marked = filteredReviews.findIndex((review) => review._id === alert.reviewId);
    return (
      <View style={styles.alertCard}>
        <View style={styles.alertTop}>
          <Ionicons name="chatbubble-ellipses-outline" size={22} color={Colors.warning} style={styles.alertIcon} />
          <View style={styles.alertText}>
            {!!alert.salonName && <Text style={styles.alertSalon}>{alert.salonName}</Text>}
            <Text style={styles.alertTitle} accessibilityRole="header">Recent feedback needs attention</Text>
          </View>
          <TouchableOpacity style={styles.alertClose} onPress={alert.dismiss}
            accessibilityRole="button" accessibilityLabel="Dismiss this alert">
            <Ionicons name="close" size={20} color={Colors.textSecondary} />
          </TouchableOpacity>
        </View>
        <Text style={styles.alertBody}>
          We've noticed a change in recent customer feedback for this salon. Review the latest feedback to see where you can improve.
        </Text>
        {!!alert.status && (
          <Text style={styles.alertBody} accessibilityLiveRegion="polite">{LOOKUP[alert.status](alert.page)}</Text>
        )}
        {alert.status === 'here' && marked >= 0 && (
          <TouchableOpacity style={styles.alertAction} accessibilityRole="button"
            onPress={() => list.current?.scrollToIndex({ index: marked, viewPosition: 0.2 })}>
            <Text style={styles.alertActionText}>Go to the review</Text>
          </TouchableOpacity>
        )}
        {alert.status === 'failed' && (
          <TouchableOpacity style={styles.alertAction} accessibilityRole="button" onPress={alert.retry}>
            <Text style={styles.alertActionText}>Try again</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  const renderReview = ({ item }) => {
    const marked = !!alert?.reviewId && item._id === alert.reviewId;
    const customerName =
      item.customerName || item.customer?.name || 'Customer';

    const ownerReply = item.ownerReply;

    return (
      <View style={[styles.reviewCard, marked && styles.markedCard]}>
        {marked && <Text style={styles.markedText}>One of the recent reviews</Text>}
        <View style={styles.reviewHeader}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>
              {customerName.charAt(0).toUpperCase()}
            </Text>
          </View>

          <View style={styles.customerInfo}>
            <Text style={styles.customerName}>{customerName}</Text>
            <Text style={styles.reviewDate}>
              {reviewDate(item.createdAt)}
            </Text>
          </View>

          {renderStars(item.rating)}
        </View>

        <Text style={styles.reviewComment}>
          {item.comment || item.review || 'No written comment.'}
        </Text>

        {!!onReply && <>
        {ownerReply ? (
          <View style={styles.replyPreview}>
            <Text style={styles.replyLabel}>YOUR RESPONSE</Text>
            <Text style={styles.replyContent}>{ownerReply}</Text>
          </View>
        ) : (
          <View style={styles.unrepliedNotice}>
            <Ionicons
              name="chatbubble-ellipses-outline"
              size={15}
              color={Colors.textSecondary}
            />
            <Text style={styles.unrepliedText}>No response yet</Text>
          </View>
        )}

        <TouchableOpacity
          style={styles.replyButton}
          onPress={() => openReply(item)}
        >
          <Ionicons
            name="chatbubble-outline"
            size={16}
            color={Colors.secondary}
          />
          <Text style={styles.replyButtonText}>
            {ownerReply ? 'Edit response' : 'Reply to review'}
          </Text>
        </TouchableOpacity>
        </>}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={onBack}>
          <Ionicons name="arrow-back" size={22} color={Colors.text} />
        </TouchableOpacity>

        <View>
          <Text style={styles.title}>Customer Reviews</Text>
          <Text style={styles.subtitle}>Feedback from your customers</Text>
        </View>
      </View>

      {salon.salons.length > 0 && (
        <View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 12, gap: 8 }}>
            {salon.salons.map(row => (
              <TouchableOpacity key={row._id} onPress={() => salon.select(row._id)}
                accessibilityRole="radio" accessibilityState={{ checked: row._id === salon.branchId }}
                style={[styles.salonChip, row._id === salon.branchId && styles.activeFilterButton]}>
                <Text style={[styles.filterText, row._id === salon.branchId && styles.activeFilterText]}>
                  {[row.name, row.address || row.area].filter(Boolean).join(' · ')}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      )}
      {notice ? (
        <View style={styles.stateContainer} accessibilityLiveRegion="polite">
          <Ionicons name="chatbubble-ellipses-outline" size={36} color={Colors.textMuted} />
          <Text style={styles.stateTitle}>{notice.title}</Text>
          <Text style={styles.stateText}>{notice.text}</Text>
          <TouchableOpacity style={styles.retryButton} accessibilityRole="button" onPress={onNotice}>
            <Text style={styles.retryText}>{notice.action}</Text>
          </TouchableOpacity>
        </View>
      ) : !salon.branchId && !loading && !error ? (
        <View style={styles.stateContainer}>
          <Text style={styles.stateText}>{salon.salons.length
            ? 'Select a salon to read its feedback.' : 'No approved salon available.'}</Text>
          <TouchableOpacity style={styles.retryButton} onPress={() => salon.load()}>
            <Text style={styles.retryText}>Refresh salons</Text>
          </TouchableOpacity>
        </View>
      ) : loading && reviews.length === 0 ? (
        <View style={styles.stateContainer}>
          <ActivityIndicator size="large" color={Colors.secondary} />
          <Text style={styles.stateText}>Loading reviews...</Text>
        </View>
      ) : error && reviews.length === 0 ? (
        <View style={styles.stateContainer}>
          <Ionicons
            name="alert-circle-outline"
            size={36}
            color={Colors.error}
          />
          <Text style={styles.stateTitle}>Couldn't load reviews</Text>
          <Text style={styles.stateText}>{error}</Text>
          <TouchableOpacity style={styles.retryButton} onPress={onRetry}>
            <Text style={styles.retryText}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <FlatList
            key={page}
            ref={list}
            onScrollToIndexFailed={() => list.current?.scrollToEnd()}
            data={filteredReviews}
            ListFooterComponent={pager}
            keyExtractor={(item, index) =>
              String(item._id || item.id || index)
            }
            renderItem={renderReview}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            refreshing={loading}
            onRefresh={onRefresh}
            ListHeaderComponent={
              <>
                {!!alert && renderAlert()}
                <View style={styles.ratingCard}>
                  <View style={styles.ratingMain}>
                    <Text style={styles.averageRating}>
                      {averageRating ?? '—'}
                    </Text>
                    {renderStars(averageRating || 0)}
                    <Text style={styles.totalReviews}>
                      {stats?.totalRatings ?? '—'} {stats?.totalRatings === 1 ? 'review' : 'reviews'}
                    </Text>
                  </View>

                  <View style={styles.ratingDivider} />

                  <View style={styles.ratingDescription}>
                    <Text style={styles.ratingHeading}>Customer feedback</Text>
                    <Text style={styles.ratingSubtext}>
                      Reviews submitted by your salon customers.
                    </Text>
                  </View>
                </View>

                {!!onReply && <View style={styles.filterRow}>
                  {FILTERS.map((filter) => {
                    const active = activeFilter === filter;

                    return (
                      <TouchableOpacity
                        key={filter}
                        onPress={() => setActiveFilter(filter)}
                        style={[
                          styles.filterButton,
                          active && styles.activeFilterButton,
                        ]}
                      >
                        <Text
                          style={[
                            styles.filterText,
                            active && styles.activeFilterText,
                          ]}
                        >
                          {filter}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>}

                <Text style={styles.sectionTitle}>
                  {activeFilter === 'All'
                    ? 'All reviews'
                    : `${activeFilter} reviews`}
                </Text>
              </>
            }
            ListEmptyComponent={
              <View style={styles.emptyContainer}>
                <Ionicons
                  name="chatbubbles-outline"
                  size={34}
                  color={Colors.textMuted}
                />
                <Text style={styles.emptyTitle}>No reviews found</Text>
                <Text style={styles.emptyText}>
                  {reviews.length === 0
                    ? 'Customer reviews will appear here when available.'
                    : 'There are no reviews in this category.'}
                </Text>
              </View>
            }
          />
        </>
      )}

      {!!onReply && <Modal
        visible={Boolean(selectedReview)}
        transparent
        animationType="slide"
        onRequestClose={closeReply}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <TouchableOpacity
            style={styles.modalBackdrop}
            activeOpacity={1}
            onPress={closeReply}
          />

          <View style={styles.replyModal}>
            <View style={styles.modalHandle} />

            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Your response</Text>
                <Text style={styles.modalSubtitle}>
                  Reply to {selectedReview?.customerName ||
                    selectedReview?.customer?.name ||
                    'customer'}
                </Text>
              </View>

              <TouchableOpacity onPress={closeReply} disabled={replying}>
                <Ionicons
                  name="close-circle-outline"
                  size={27}
                  color={Colors.textSecondary}
                />
              </TouchableOpacity>
            </View>

            <TextInput
              value={replyText}
              onChangeText={setReplyText}
              placeholder="Write a thoughtful response..."
              placeholderTextColor={Colors.textMuted}
              multiline
              maxLength={1000}
              textAlignVertical="top"
              style={styles.replyInput}
              editable={!replying}
            />

            <Text style={styles.characterCount}>
              {replyText.length}/1000
            </Text>

            <TouchableOpacity
              style={[
                styles.submitButton,
                (!replyText.trim() || replying) && styles.disabledButton,
              ]}
              onPress={submitReply}
              disabled={!replyText.trim() || replying}
            >
              {replying ? (
                <ActivityIndicator color={Colors.textLight} />
              ) : (
                <Text style={styles.submitButtonText}>Submit response</Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>}
    </SafeAreaView>
  );
};

export default OwnerReviewsScreen;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 15,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  title: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.text,
  },
  subtitle: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 3,
  },
  listContent: {
    padding: 20,
    paddingBottom: 40,
    flexGrow: 1,
  },
  ratingCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 20,
  },
  ratingMain: {
    alignItems: 'center',
    minWidth: 105,
  },
  averageRating: {
    fontSize: 34,
    fontWeight: '700',
    color: Colors.text,
  },
  stars: {
    flexDirection: 'row',
    gap: 3,
    marginTop: 5,
  },
  totalReviews: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 6,
  },
  ratingDivider: {
    width: 1,
    height: 65,
    backgroundColor: Colors.border,
    marginHorizontal: 16,
  },
  ratingDescription: {
    flex: 1,
  },
  ratingHeading: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.text,
  },
  ratingSubtext: {
    fontSize: 12,
    lineHeight: 18,
    color: Colors.textSecondary,
    marginTop: 6,
  },
  filterRow: {
    flexDirection: 'row',
    backgroundColor: Colors.surfaceSecondary,
    padding: 4,
    borderRadius: 11,
    marginBottom: 22,
  },
  alertCard: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.warning,
    padding: 16,
    marginBottom: 20,
  },
  alertTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  alertIcon: {
    marginTop: 2,
  },
  alertText: {
    flex: 1,
    marginHorizontal: 11,
  },
  alertSalon: {
    fontSize: 13,
    lineHeight: 18,
    color: Colors.textSecondary,
    marginBottom: 2,
  },
  alertTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
    color: Colors.text,
  },
  alertClose: {
    minWidth: 48,
    minHeight: 48,
    marginTop: -12,
    marginRight: -12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  alertBody: {
    fontSize: 14,
    lineHeight: 21,
    color: Colors.textSecondary,
    marginTop: 8,
  },
  alertAction: {
    alignSelf: 'flex-start',
    minHeight: 48,
    justifyContent: 'center',
    paddingRight: 16,
  },
  alertActionText: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.primary,
    textDecorationLine: 'underline',
  },
  markedCard: {
    borderWidth: 2,
    borderColor: Colors.secondary,
  },
  markedText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.textSecondary,
    marginBottom: 10,
  },
  salonChip: {
    paddingVertical: 12,
    paddingHorizontal: 15,
    borderRadius: 12,
    backgroundColor: Colors.surfaceSecondary,
  },
  filterButton: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 8,
  },
  activeFilterButton: {
    backgroundColor: Colors.primary,
  },
  filterText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  activeFilterText: {
    color: Colors.textLight,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Colors.text,
    marginBottom: 13,
  },
  reviewCard: {
    backgroundColor: Colors.surface,
    borderRadius: 15,
    padding: 16,
    marginBottom: 13,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  reviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatar: {
    width: 39,
    height: 39,
    borderRadius: 13,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.secondary,
  },
  customerInfo: {
    flex: 1,
    marginLeft: 11,
  },
  customerName: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.text,
  },
  reviewDate: {
    fontSize: 11,
    color: Colors.textMuted,
    marginTop: 3,
  },
  reviewComment: {
    fontSize: 13,
    lineHeight: 20,
    color: Colors.textSecondary,
    marginTop: 16,
  },
  replyPreview: {
    backgroundColor: Colors.background,
    borderRadius: 10,
    padding: 12,
    marginTop: 15,
  },
  replyLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: Colors.secondary,
    marginBottom: 6,
  },
  replyContent: {
    fontSize: 12,
    lineHeight: 18,
    color: Colors.text,
  },
  unrepliedNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 14,
    gap: 7,
  },
  unrepliedText: {
    fontSize: 11,
    color: Colors.textSecondary,
  },
  replyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginTop: 15,
    paddingVertical: 8,
    gap: 7,
  },
  replyButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.secondary,
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: 45,
    paddingHorizontal: 20,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.text,
    marginTop: 12,
  },
  emptyText: {
    fontSize: 12,
    lineHeight: 18,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: 6,
  },
  stateContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 30,
  },
  stateTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.text,
    marginTop: 13,
  },
  stateText: {
    fontSize: 13,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: 7,
  },
  retryButton: {
    backgroundColor: Colors.primary,
    borderRadius: 10,
    paddingHorizontal: 22,
    paddingVertical: 11,
    marginTop: 17,
  },
  retryText: {
    color: Colors.textLight,
    fontWeight: '600',
    fontSize: 13,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  replyModal: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 22,
    paddingBottom: 32,
  },
  modalHandle: {
    width: 40,
    height: 4,
    borderRadius: 3,
    backgroundColor: Colors.border,
    alignSelf: 'center',
    marginBottom: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 18,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.text,
  },
  modalSubtitle: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 4,
  },
  replyInput: {
    minHeight: 125,
    backgroundColor: Colors.background,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 14,
    fontSize: 13,
    color: Colors.text,
  },
  characterCount: {
    fontSize: 10,
    color: Colors.textMuted,
    textAlign: 'right',
    marginTop: 7,
  },
  submitButton: {
    backgroundColor: Colors.primary,
    borderRadius: 12,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 17,
  },
  disabledButton: {
    opacity: 0.45,
  },
  submitButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textLight,
  },
});
