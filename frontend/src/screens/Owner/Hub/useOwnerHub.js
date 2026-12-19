import { useCallback, useEffect, useRef, useState } from 'react';
import useAuthStore from '../../../store/useAuthStore';
import useReviewPage, { useReviewSalon } from '../../../hooks/useReviewPage';
import ownerService from '../../../services/ownerService';
import { accountOf } from '../../../utils/bookingUtils';

const useOwnerHub = () => {
  const account = useAuthStore(accountOf);

  const [schedule, setSchedule] = useState([]);
  const salon = useReviewSalon();
  const feedback = useReviewPage('owner', salon.branchId, 3);

  const [scheduleLoading, setScheduleLoading] = useState(true);

  const [scheduleConfigured, setScheduleConfigured] = useState(false);

  const [scheduleError, setScheduleError] = useState(null);

  const [refreshing, setRefreshing] = useState(false);
  const reading = useRef(0);

  const loadSchedule = useCallback(async () => {
    const number = ++reading.current;
    const current = () => number === reading.current && accountOf(useAuthStore.getState()) === account;
    setScheduleLoading(true);
    setScheduleError(null);

    try {
      const result = await ownerService.getTodaySchedule(useAuthStore.getState().token);
      if (!current()) return;

      setScheduleConfigured(result.configured);
      setSchedule(result.data || []);
    } catch (error) {
      if (!current()) return;
      setSchedule([]);
      setScheduleError(
        error.response?.data?.message ||
          error.message ||
          'Unable to load today\'s schedule.'
      );
    } finally {
      if (number === reading.current) setScheduleLoading(false);
    }
  }, [account]);

  const loadReviews = feedback.reload;

  const refresh = useCallback(async () => {
    setRefreshing(true);

    await Promise.all([loadSchedule(), loadReviews()]);

    setRefreshing(false);
  }, [loadSchedule, loadReviews]);

  useEffect(() => {
    // Nothing of another account's day stays on screen.
    setSchedule([]);
    loadSchedule();
    return () => { reading.current++; };
  }, [loadSchedule]);

  const active = salon.salons.find(row => row._id === salon.branchId);

  return {
    schedule,
    reviews: feedback.reviews,
    reviewSalon: active?.name,
    salons: salon.salons,
    activeId: salon.branchId,
    activeName: active?.name || '',
    salonsLoading: salon.loading,
    salonsError: salon.error,
    selectSalon: salon.select,
    reloadSalons: salon.load,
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
