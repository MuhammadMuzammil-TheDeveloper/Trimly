import React, { useCallback, useEffect, useRef, useState } from 'react';

import useAuthStore from '../../../store/useAuthStore';
import { useReviewSalon } from '../../../hooks/useReviewPage';
import statisticsService, { getErrorMessage } from '../../../services/statisticsService';
import { accountOf } from '../../../utils/bookingUtils';
import { supports } from '../../../utils/featureFlags';
import { analyticsFailure } from '../../../utils/ownerAnalytics';
import OwnerAnalyticsScreen from './OwnerAnalyticsScreen';

const EMPTY = { scope: '', analytics: null, error: null };

// With the M7 charts on, an account whose roles are known must still be a salon owner.
const ownsSalons = state => !supports('m7Charts') || !Array.isArray(state?.user?.roles) ||
  state.user.roles.includes('SALON_OWNER');

// Loads statistics for the salon the owner has selected and hands them to the analytics UI.
// What is shown always belongs to the current account, salon and period: a slower answer for an
// earlier choice is dropped, and nothing from another choice stays on screen while the next loads.
const OwnerAnalyticsContainer = ({ navigation }) => {
  const charts = supports('m7Charts');
  const account = useAuthStore(accountOf);
  const allowed = useAuthStore(ownsSalons);
  const salon = useReviewSalon();
  const branchId = salon.branchId;
  const [period, setPeriod] = useState('week');
  const scope = [account, branchId, period].join('/');
  const [result, setResult] = useState(EMPTY);
  const [checks, setChecks] = useState(0);
  const reading = useRef(0);

  const read = useCallback(async (refresh) => {
    const number = ++reading.current;
    if (!account || !branchId || !allowed) return;
    const current = () => number === reading.current && accountOf(useAuthStore.getState()) === account &&
      ownsSalons(useAuthStore.getState());
    // A refresh keeps the figures of this same account, salon and period on screen while it reads.
    setResult(last => (refresh && last.scope === scope && last.analytics ? { ...last, refreshing: true, notice: '' } : EMPTY));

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
          ...(charts && { rating: data.rating, chartIssue: data.chartIssue }),
        },
      });
    } catch (err) {
      if (!current()) return;
      if (!charts) {
        setResult({ scope, analytics: null, error: getErrorMessage(err, 'Unable to load analytics.') });
        return;
      }
      const failure = analyticsFailure(err);
      const failed = { scope, analytics: null, error: failure.message, title: failure.title, denied: failure.denied };
      setResult(last => (last.scope === scope && last.analytics && !failure.denied && !failure.signedOut
        ? { ...last, refreshing: false, notice: `Not refreshed. ${failure.message}` } : failed));
    }
  }, [account, allowed, branchId, charts, period, scope]);

  const load = useCallback(() => read(false), [read]);
  const refresh = useCallback(() => read(true), [read]);

  useEffect(() => {
    load();
    return () => { reading.current++; };
  }, [load, checks]);

  // After a refusal the salon list is read first: the salon may no longer be this owner's.
  const checkAccess = async () => {
    await salon.load();
    setChecks(number => number + 1);
  };

  const mine = result.scope === scope && allowed ? result : EMPTY;
  let error = mine.error;
  let onRetry = mine.denied ? checkAccess : load;
  if (!allowed) {
    error = 'This account no longer has salon owner access.';
    onRetry = null;
  } else if (salon.error) {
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
      {...(charts && {
        charts,
        errorTitle: !allowed ? 'Owner access needed' : !salon.error && !branchId && salon.salons.length ? 'Which salon?'
          : (!salon.error && mine.title) || undefined,
        denied: !!mine.denied && !salon.error,
        notice: mine.notice,
        refreshing: !!mine.refreshing,
        onRefresh: refresh,
      })}
    />
  );
};

export default OwnerAnalyticsContainer;
