import React, { useCallback, useEffect, useRef, useState } from 'react';

import useAuthStore from '../../../store/useAuthStore';
import { useReviewSalon } from '../../../hooks/useReviewPage';
import statisticsService, { getErrorMessage } from '../../../services/statisticsService';
import { accountOf } from '../../../utils/bookingUtils';
import OwnerAnalyticsScreen from './OwnerAnalyticsScreen';

// Loads statistics for the salon the owner has selected and hands them to the analytics UI.
// What is shown always belongs to the current account, salon and period: a slower answer for an
// earlier choice is dropped, and nothing from another choice stays on screen while the next loads.
const OwnerAnalyticsContainer = ({ navigation }) => {
  const account = useAuthStore(accountOf);
  const salon = useReviewSalon();
  const branchId = salon.branchId;
  const [period, setPeriod] = useState('week');
  const scope = [account, branchId, period].join('/');
  const [result, setResult] = useState({ scope: '', analytics: null, error: null });
  const reading = useRef(0);

  const load = useCallback(async () => {
    const number = ++reading.current;
    if (!account || !branchId) return;
    const current = () => number === reading.current && accountOf(useAuthStore.getState()) === account;
    setResult({ scope: '', analytics: null, error: null });

    try {
      const data = await statisticsService.getSalonStatistics(useAuthStore.getState().token, branchId, period);
      if (!current()) return;

      setResult({
        scope,
        error: null,
        analytics: {
          totalRevenue: data.summary.totalRevenue,
          totalAppointments: data.summary.totalAppointments,
          completedAppointments: data.summary.completedAppointments,
          averageRating: Number(data.rating?.average || 0).toFixed(1),
          revenueTrend: data.revenueTrend,
          peakHours: data.peakHours,
          topBarbers: data.topBarbers,
        },
      });
    } catch (err) {
      if (current()) setResult({ scope, analytics: null, error: getErrorMessage(err, 'Unable to load analytics.') });
    }
  }, [account, branchId, period, scope]);

  useEffect(() => {
    load();
    return () => { reading.current++; };
  }, [load]);

  const mine = result.scope === scope ? result : { analytics: null, error: null };
  let error = mine.error;
  let onRetry = load;
  if (salon.error) {
    error = salon.error;
    onRetry = salon.load;
  } else if (!branchId && !salon.loading) {
    error = salon.salons.length ? 'Choose a salon to see its statistics.' : 'No approved salon is registered to this account.';
    onRetry = salon.load;
  }
  const loading = !error && (salon.loading || (!!branchId && !mine.analytics));

  return (
    <OwnerAnalyticsScreen
      analytics={mine.analytics}
      loading={loading}
      error={error}
      selectedPeriod={period}
      onPeriodChange={setPeriod}
      onRetry={onRetry}
      onBack={() => navigation.goBack()}
      salons={salon.salons}
      activeId={branchId}
      onSelectSalon={salon.select}
    />
  );
};

export default OwnerAnalyticsContainer;
