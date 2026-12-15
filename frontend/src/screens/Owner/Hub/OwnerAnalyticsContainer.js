import React, { useCallback, useEffect, useState } from 'react';

import useAuthStore from '../../../store/useAuthStore';
import statisticsService, { getErrorMessage } from '../../../services/statisticsService';
import OwnerAnalyticsScreen from './OwnerAnalyticsScreen';

// Loads salon statistics and hands them to the existing analytics UI.
// Optional route param: { branchId } (defaults to the owner's first salon).
const OwnerAnalyticsContainer = ({ navigation, route }) => {
  const token = useAuthStore((state) => state.token);
  const initialBranchId = route?.params?.branchId || null;

  const [period, setPeriod] = useState('week');
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      let branchId = initialBranchId;
      if (!branchId) {
        const salons = await statisticsService.getOwnerSalons(token);
        branchId = salons[0]?._id;
      }
      if (!branchId) throw new Error('No salon found for this account.');

      const data = await statisticsService.getSalonStatistics(token, branchId, period);

      setAnalytics({
        totalRevenue: data.summary.totalRevenue,
        totalAppointments: data.summary.totalAppointments,
        completedAppointments: data.summary.completedAppointments,
        averageRating: Number(data.rating?.average || 0).toFixed(1),
        revenueTrend: data.revenueTrend,
        peakHours: data.peakHours,
        topBarbers: data.topBarbers,
      });
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to load analytics.'));
    } finally {
      setLoading(false);
    }
  }, [token, period, initialBranchId]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <OwnerAnalyticsScreen
      analytics={analytics}
      loading={loading}
      error={error}
      selectedPeriod={period}
      onPeriodChange={setPeriod}
      onRetry={load}
      onBack={() => navigation.goBack()}
    />
  );
};

export default OwnerAnalyticsContainer;
