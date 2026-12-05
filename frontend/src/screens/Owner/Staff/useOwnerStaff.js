
import { useCallback, useEffect, useState } from 'react';

import useAuthStore from '../../../store/useAuthStore';
import ownerStaffService from '../../../services/ownerStaffService';

const getErrorMessage = (error) =>
  error?.response?.data?.error?.message ||
  error?.response?.data?.message ||
  error?.message ||
  'Something went wrong. Please try again.';

const useOwnerStaff = () => {
  const token = useAuthStore((state) => state.token);

  const [barbers, setBarbers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState(null);

  const [page, setPage] = useState(1);
  const [limit] = useState(10);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const fetchBarbers = useCallback(
    async (pageNumber = 1, isRefresh = false) => {
      if (!token) {
        setError('Authentication required.');
        setLoading(false);
        setRefreshing(false);
        return;
      }

      try {
        setError(null);

        if (isRefresh) {
          setRefreshing(true);
        } else {
          setLoading(true);
        }

        const response = await ownerStaffService.getBarbers(token, {
          page: pageNumber,
          limit,
        });

        const result = response?.data;

        setBarbers(result?.barbers || []);
        setPage(result?.page || pageNumber);
        setTotal(result?.total || 0);
        setTotalPages(result?.totalPages || 1);
      } catch (err) {
        setError(getErrorMessage(err));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [token, limit]
  );

  useEffect(() => {
    fetchBarbers(1);
  }, [fetchBarbers]);

  const refreshBarbers = useCallback(() => {
    return fetchBarbers(page, true);
  }, [fetchBarbers, page]);

  const goToPage = useCallback(
    (nextPage) => {
      if (nextPage < 1 || nextPage > totalPages || nextPage === page) {
        return;
      }

      fetchBarbers(nextPage);
    },
    [fetchBarbers, page, totalPages]
  );

  const addBarber = useCallback(
    async (payload) => {
      try {
        setActionLoading(true);
        setError(null);

        const response = await ownerStaffService.addBarber(token, payload);

        await fetchBarbers(1, true);

        return {
          success: true,
          data: response?.data,
          message: response?.message || 'Barber added successfully.',
        };
      } catch (err) {
        return {
          success: false,
          message: getErrorMessage(err),
        };
      } finally {
        setActionLoading(false);
      }
    },
    [token, fetchBarbers]
  );

  const removeBarber = useCallback(
    async (barberProfileId, reason) => {
      try {
        setActionLoading(true);
        setError(null);

        const response = await ownerStaffService.removeBarber(
          token,
          barberProfileId,
          { reason }
        );

        await fetchBarbers(page, true);

        return {
          success: true,
          data: response?.data,
          message: response?.message || 'Barber removed successfully.',
        };
      } catch (err) {
        return {
          success: false,
          message: getErrorMessage(err),
        };
      } finally {
        setActionLoading(false);
      }
    },
    [token, page, fetchBarbers]
  );

  const getBarberSchedule = useCallback(
    async (barberProfileId) => {
      try {
        const response = await ownerStaffService.getBarberSchedule(
          token,
          barberProfileId
        );

        return {
          success: true,
          data: response?.data,
        };
      } catch (err) {
        return {
          success: false,
          message: getErrorMessage(err),
        };
      }
    },
    [token]
  );

  const setBarberSchedule = useCallback(
    async (barberProfileId, payload) => {
      try {
        setActionLoading(true);

        const response = await ownerStaffService.setBarberSchedule(
          token,
          barberProfileId,
          payload
        );

        return {
          success: true,
          data: response?.data,
          message: response?.message || 'Schedule updated successfully.',
        };
      } catch (err) {
        return {
          success: false,
          message: getErrorMessage(err),
        };
      } finally {
        setActionLoading(false);
      }
    },
    [token]
  );

  const reviewScheduleRequest = useCallback(
    async (requestId, payload) => {
      try {
        setActionLoading(true);

        const response = await ownerStaffService.reviewScheduleRequest(
          token,
          requestId,
          payload
        );

        return {
          success: true,
          data: response?.data,
          message: response?.message || 'Schedule request reviewed.',
        };
      } catch (err) {
        return {
          success: false,
          message: getErrorMessage(err),
        };
      } finally {
        setActionLoading(false);
      }
    },
    [token]
  );

  return {
    barbers,
    loading,
    refreshing,
    actionLoading,
    error,

    page,
    limit,
    total,
    totalPages,

    fetchBarbers,
    refreshBarbers,
    goToPage,

    addBarber,
    removeBarber,

    getBarberSchedule,
    setBarberSchedule,
    reviewScheduleRequest,
  };
};

export default useOwnerStaff;
