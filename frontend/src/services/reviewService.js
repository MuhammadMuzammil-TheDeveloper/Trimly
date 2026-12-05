
import api from './api';

const getAuthConfig = (token) => ({
  headers: {
    Authorization: `Bearer ${token}`,
  },
});

const reviewService = {
  // Submit a review for a completed booking
  submitReview: async (reviewData, token) => {
    const response = await api.post(
      '/api/reviews',
      reviewData,
      getAuthConfig(token)
    );

    return response.data;
  },

  // Get reviews and rating statistics for a barber
  getBarberReviews: async (
    barberId,
    token,
    page = 1,
    limit = 10
  ) => {
    const response = await api.get(
      `/api/reviews/barber/${barberId}`,
      {
        params: {
          page,
          limit,
        },
        ...getAuthConfig(token),
      }
    );

    return response.data.data;
  },
};

export default reviewService;
