
import { useCallback, useEffect, useState } from 'react';
import useAuthStore from '../../../store/useAuthStore';
import useReviewPage, { useReviewSalon } from '../../../hooks/useReviewPage';
import ownerService from '../../../services/ownerService';

const useOwnerHub = () => {
  const token = useAuthStore((state) => state.token);

  const [schedule, setSchedule] = useState([]);
  const salon = useReviewSalon();
  const feedback = useReviewPage('owner', salon.branchId, 3);

  const [scheduleLoading, setScheduleLoading] = useState(true);

  const [scheduleConfigured, setScheduleConfigured] = useState(false);

  const [scheduleError, setScheduleError] = useState(null);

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

  const loadReviews = feedback.reload;

  const refresh = useCallback(async () => {
    setRefreshing(true);

    await Promise.all([loadSchedule(), loadReviews()]);

    setRefreshing(false);
  }, [loadSchedule, loadReviews]);

  useEffect(() => {
    loadSchedule();
  }, [loadSchedule]);

  return {
    schedule,
    reviews: feedback.reviews,
    reviewSalon: salon.salons.find(row => row._id === salon.branchId)?.name,
    scheduleLoading,
    reviewsLoading: salon.loading || feedback.loading,
    scheduleConfigured,
    reviewsConfigured: !!salon.branchId,
    scheduleError,
    reviewsError: salon.error || feedback.error,
    refreshing,
    refresh,
    retrySchedule: loadSchedule,
    retryReviews: salon.error ? salon.load : loadReviews,
  };
};

export default useOwnerHub;
