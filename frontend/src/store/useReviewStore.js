
import { create } from 'zustand';
import reviewService from '../services/reviewService';

const useReviewStore = create((set, get) => ({
  // State
  reviews: [],
  stats: null,
  total: 0,
  page: 1,
  limit: 10,
  totalPages: 0,

  loading: false,
  submitting: false,
  error: null,

  // Submit customer review
  submitReview: async (reviewData, token) => {
    try {
      set({
        submitting: true,
        error: null,
      });

      const response = await reviewService.submitReview(
        reviewData,
        token
      );

      return response;
    } catch (error) {
      const message =
        error.response?.data?.message ||
        'Unable to submit review. Please try again.';

      set({ error: message });

      throw error;
    } finally {
      set({ submitting: false });
    }
  },

  // Fetch reviews for a barber
  fetchBarberReviews: async (
    barberId,
    token,
    page = 1,
    limit = 10,
    loadMore = false
  ) => {
    try {
      set({
        loading: true,
        error: null,
      });

      const result = await reviewService.getBarberReviews(
        barberId,
        token,
        page,
        limit
      );

      set((state) => ({
        reviews: loadMore
          ? [...state.reviews, ...(result.reviews || [])]
          : result.reviews || [],

        stats: result.stats || null,
        total: result.total || 0,
        page: result.page || page,
        limit: result.limit || limit,
        totalPages: result.totalPages || 0,
      }));

      return result;
    } catch (error) {
      const message =
        error.response?.data?.message ||
        'Unable to load barber reviews. Please try again.';

      set({ error: message });

      throw error;
    } finally {
      set({ loading: false });
    }
  },

  // Clear review data
  clearReviews: () => {
    set({
      reviews: [],
      stats: null,
      total: 0,
      page: 1,
      limit: 10,
      totalPages: 0,
      error: null,
    });
  },

  // Clear error
  clearError: () => set({ error: null }),
}));

export default useReviewStore;
