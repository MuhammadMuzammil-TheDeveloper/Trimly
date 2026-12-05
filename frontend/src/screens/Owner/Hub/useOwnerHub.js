
import { useCallback, useEffect, useState } from 'react';
import useAuthStore from '../../../store/useAuthStore';
import ownerService from '../../../services/ownerService';

const useOwnerHub = () => {
  const token = useAuthStore((state) => state.token);

  const [schedule, setSchedule] = useState([]);
  const [reviews, setReviews] = useState([]);

  const [scheduleLoading, setScheduleLoading] = useState(true);
  const [reviewsLoading, setReviewsLoading] = useState(true);

  const [scheduleConfigured, setScheduleConfigured] = useState(false);
  const [reviewsConfigured, setReviewsConfigured] = useState(false);

  const [scheduleError, setScheduleError] = useState(null);
  const [reviewsError, setReviewsError] = useState(null);

  const [refreshing, setRefreshing] = useState(false);

  const loadSchedule = useCallback(async () => {
    setScheduleLoading(true);
    setScheduleError(null);

    try {
      const result = await ownerService.getTodaySchedule(token);

      setScheduleConfigured(result.configured);
      setSchedule(result.data || []);
    } catch (error) {
      setScheduleError(
        error.response?.data?.message ||
          error.message ||
          'Unable to load today\'s schedule.'
      );
    } finally {
      setScheduleLoading(false);
    }
  }, [token]);

  const loadReviews = useCallback(async () => {
    setReviewsLoading(true);
    setReviewsError(null);

    try {
      const result = await ownerService.getReviews(token);

      setReviewsConfigured(result.configured);
      setReviews(result.data || []);
    } catch (error) {
      setReviewsError(
        error.response?.data?.message ||
          error.message ||
          'Unable to load reviews.'
      );
    } finally {
      setReviewsLoading(false);
    }
  }, [token]);

  const refresh = useCallback(async () => {
    setRefreshing(true);

    await Promise.all([loadSchedule(), loadReviews()]);

    setRefreshing(false);
  }, [loadSchedule, loadReviews]);

  useEffect(() => {
    loadSchedule();
    loadReviews();
  }, [loadSchedule, loadReviews]);

  return {
    schedule,
    reviews,
    scheduleLoading,
    reviewsLoading,
    scheduleConfigured,
    reviewsConfigured,
    scheduleError,
    reviewsError,
    refreshing,
    refresh,
    retrySchedule: loadSchedule,
    retryReviews: loadReviews,
  };
};

export default useOwnerHub;
