import {
  getCustomerProfile,
  updateCustomerProfile,
} from "../services/customer/profileService.js";
import {
  fetchSalonBarbers,
  fetchAvailableDates,
  fetchAvailableSlots,
} from "../services/customer/bookingDetailsService.js";
import { getSalonOpeningHours as getSalonOpeningHoursService } from "../services/customer/salonOpeningHoursService.js";
import { getServicePrice as getServicePriceService } from "../services/customer/servicePriceService.js";
import { getAllServices as getAllServicesService } from "../services/customer/allServicesService.js";
import { getSuggestedSlots as getSuggestedSlotsService } from "../services/customer/suggestedSlotsService.js";

import { getNearbySalons as getNearbySalonsService } from "../services/customer/nearbySalonService.js";

import { checkSlotAvailability as checkSlotAvailabilityService } from "../services/customer/checkSlotAvailabilityService.js";
import { getBarberAvailabilityStatus as getBarberAvailabilityStatusService } from "../services/customer/barberAvailabilityStatusService.js";
import { getBarberRating as getBarberRatingService } from "../services/customer/barberRatingService.js";
import { searchServices as searchServicesService } from "../services/customer/searchServicesService.js";
import { getServicesByCategory as getServicesByCategoryService } from "../services/customer/servicesByCategoryService.js";

import { getSalonReviews as getSalonReviewsService } from "../services/customer/salonService.js";
import {
  getSalons,
  searchSalons as searchSalonsService,
  filterSalonsByArea as filterSalonsByAreaService,
  getSalonById,
} from "../services/customer/salonService.js";

import {
  getBranchCategories,
  getBranchServices,
  getServiceById,
} from "../services/customer/serviceService.js";

import {
  getBranchBarbers,
  getBarberById,
  getBarberSchedule,
} from "../services/customer/barberService.js";

import { getBarberAvailability } from "../services/customer/availabilityService.js";
import { setBreakReminder } from "../services/customer/breakReminderService.js";


import {
  getFavorites,
  getFavoriteBarbers,
  getFavoriteSalons,
  addFavoriteBranch,
  removeFavoriteBranch,
  addFavoriteBarber,
  removeFavoriteBarber,
} from "../services/customer/favoriteService.js";


import {
  createReview,
  getMyReviews,
  getBranchReviews,
  getBarberReviews as getBarberReviewsService,
} from "../services/customer/reviewService.js";

import {
  getLoyaltySummary,
  getLoyaltyHistory,
} from "../services/customer/loyaltyService.js";

import {
  getMyConversations,
  startConversation,
  getConversationMessages,
  sendMessage,
  markConversationRead,
} from "../services/customer/chatService.js";

import {
  createHairstyleRecommendation,
  getMyHairstyleRequests,
  getRecommendedSalons,
  getRecommendedBarbers,
  getRecommendedServices,
  getAllRecommendations,
} from "../services/customer/recommendationService.js";

import {
  uploadProfilePhoto as uploadProfilePhotoService,
  deleteProfilePhoto as deleteProfilePhotoService,
} from "../services/customer/profilePhotoService.js";

// Get authenticated user ID
const getAuthUserId = (req) => req.user?.id ?? req.user?._id ?? req.userId;

const unauthorized = (res) =>
  res.status(401).json({
    success: false,
    message: "Authentication required",
  });

// Central error handler.
const handleError = (res, error, feature) => {
  if (error.message === "NOT_IMPLEMENTED") {
    return res.status(501).json({
      success: false,
      message: "This feature is not implemented yet",
      feature,
    });
  }

  if (error.statusCode) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
  }

  console.error(`Customer controller error (${feature}):`, error);

  return res.status(500).json({
    success: false,
    message: "Internal server error",
  });
};

// Reusable service handler.
const run = async (res, feature, serviceCall, statusCode = 200) => {
  try {
    const data = await serviceCall();

    return res.status(statusCode).json({
      success: true,
      data,
    });
  } catch (error) {
    return handleError(res, error, feature);
  }
};

// ==================== CUSTOMER PROFILE ====================

export const getMyProfile = (req, res) => {
  const userId = getAuthUserId(req);

  if (!userId) return unauthorized(res);

  return run(res, "getMyProfile", () => getCustomerProfile(userId));
};

export const updateMyProfile = (req, res) => {
  const userId = getAuthUserId(req);

  if (!userId) return unauthorized(res);

  return run(res, "updateMyProfile", () =>
    updateCustomerProfile(userId, req.body),
  );
};
// ==================== PROFILE PHOTO ====================

export const uploadMyProfilePhoto = async (req, res) => {
  const userId = getAuthUserId(req);

  if (!userId) return unauthorized(res);

  try {
    const data = await uploadProfilePhotoService(userId, req.file);

    return res.status(200).json({
      success: true,
      message: "Profile photo updated successfully",
      data,
    });
  } catch (error) {
    return handleError(res, error, "uploadMyProfilePhoto");
  }
};

// ==========================================
// API #13 - Delete My Profile Photo
// ==========================================

export const deleteMyProfilePhoto = (req, res) => {
  const userId = getAuthUserId(req);

  if (!userId) return unauthorized(res);

  return run(res, "deleteMyProfilePhoto", () =>
    deleteProfilePhotoService(userId),
  );
};

// ==================== SALON DISCOVERY ====================


const salonListResponse = async (res, feature, serviceCall) => {
  try {
    const salons = await serviceCall();

    return res.status(200).json({
      success: true,
      message:
        salons.length === 0
          ? "No salons found"
          : "Salons fetched successfully",
      data: salons,
    });
  } catch (error) {
    return handleError(res, error, feature);
  }
};

export const getAllSalons = (req, res) =>
  salonListResponse(res, "getAllSalons", () =>
    getSalons(req.query)
  );

export const searchSalons = (req, res) =>
  salonListResponse(res, "searchSalons", () =>
    searchSalonsService(req.query.q)
  );

export const filterSalonsByArea = (req, res) =>
  salonListResponse(res, "filterSalonsByArea", () =>
    filterSalonsByAreaService(req.query.area)
  );

  export const getNearbySalons = (req, res) =>
  salonListResponse(res, "getNearbySalons", () =>
    getNearbySalonsService(req.query)
  );
// export const getAllSalons = (req, res) =>
//   run(res, "getAllSalons", () => getSalons(req.query));

// export const searchSalons = (req, res) =>
//   run(res, "searchSalons", () => searchSalonsService(req.query.q));

// export const filterSalonsByArea = (req, res) =>
//   run(res, "filterSalonsByArea", () =>
//     filterSalonsByAreaService(req.query.area),
//   );

export const getSalonDetails = (req, res) =>
  run(res, "getSalonDetails", () => getSalonById(req.params.branchId));

// ==================== SERVICES ====================

export const getSalonCategories = (req, res) =>
  run(res, "getSalonCategories", () =>
    getBranchCategories(req.params.branchId),
  );

export const getSalonServices = (req, res) =>
  run(res, "getSalonServices", () =>
    getBranchServices(req.params.branchId, req.query),
  );

export const getServiceDetails = (req, res) =>
  run(res, "getServiceDetails", () =>
    getServiceById(req.params.branchId, req.params.serviceId),
  );

// ==================== BARBERS ====================

export const getSalonBarbers = (req, res) =>
  run(res, "getSalonBarbers", () =>
    fetchSalonBarbers(req.params.branchId),
  );

export const getBarberDetails = (req, res) =>
  run(res, "getBarberDetails", () => getBarberById(req.params.barberId));

export const getBarberScheduleDetails = (req, res) =>
  run(res, "getBarberScheduleDetails", () =>
    getBarberSchedule(req.params.barberId, req.query),
  );

export const getBarberAvailableSlots = (req, res) =>
  run(res, "getBarberAvailableSlots", () =>
    getBarberAvailability(req.params.barberId, req.query),
  );

// ==================== FAVORITES ====================

// ==================== FAVORITES ====================

// API 1: Get Favourite Barbers
export const getFavouriteBarbers = (req, res) => {
  const userId = getAuthUserId(req);

  if (!userId) return unauthorized(res);

  return run(res, "getFavouriteBarbers", () =>
    getFavoriteBarbers(userId)
  );
};

// API 2: Add Favourite Barber
export const addBarberToFavorites = (req, res) => {
  const userId = getAuthUserId(req);

  if (!userId) return unauthorized(res);

  return run(
    res,
    "addBarberToFavorites",
    () => addFavoriteBarber(userId, req.params.barberId),
    201
  );
};

// API 3: Remove Favourite Barber
export const removeBarberFromFavorites = (req, res) => {
  const userId = getAuthUserId(req);

  if (!userId) return unauthorized(res);

  return run(res, "removeBarberFromFavorites", () =>
    removeFavoriteBarber(userId, req.params.barberId)
  );
};

// API 4: Get Favourite Salons
export const getFavouriteSalons = (req, res) => {
  const userId = getAuthUserId(req);

  if (!userId) return unauthorized(res);

  return run(res, "getFavouriteSalons", () =>
    getFavoriteSalons(userId)
  );
};

// API 5: Add Favourite Salon
export const addBranchToFavorites = (req, res) => {
  const userId = getAuthUserId(req);

  if (!userId) return unauthorized(res);

  return run(
    res,
    "addBranchToFavorites",
    () => addFavoriteBranch(userId, req.params.branchId),
    201
  );
};

// API 6: Remove Favourite Salon
export const removeBranchFromFavorites = (req, res) => {
  const userId = getAuthUserId(req);

  if (!userId) return unauthorized(res);

  return run(res, "removeBranchFromFavorites", () =>
    removeFavoriteBranch(userId, req.params.branchId)
  );
};

// Existing combined favorites endpoint
export const getMyFavorites = (req, res) => {
  const userId = getAuthUserId(req);

  if (!userId) return unauthorized(res);

  return run(res, "getMyFavorites", () =>
    getFavorites(userId)
  );
};


// ==================== REVIEWS ====================
export const createCustomerReview = (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return unauthorized(res);

  return run(
    res,
    "createCustomerReview",
    () => createReview(userId, req.body),
    201,
  );
};

export const getCustomerReviews = (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return unauthorized(res);

  return run(res, "getCustomerReviews", () => getMyReviews(userId, req.query));
};

// ==========================================
// Get Salon Reviews
// ==========================================

export const getSalonReviews = async (req, res) => {
  try {
    const { branchId } = req.params;
    const { page = 1, limit = 10 } = req.query;

    const data = await getSalonReviewsService(branchId, page, limit);

    return res.status(200).json({
      success: true,
      message: "Salon reviews fetched successfully",
      data,
    });
  } catch (error) {
    return handleError(res, error, "getSalonReviews");
  }
};

export const getBarberReviews = (req, res) =>
  run(res, "getBarberReviews", () =>
    getBarberReviewsService(req.params.barberId, req.query),
  );

// ==================== LOYALTY ====================

export const getMyLoyaltySummary = (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return unauthorized(res);

  return run(res, "getMyLoyaltySummary", () => getLoyaltySummary(userId));
};

export const getMyLoyaltyHistory = (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return unauthorized(res);

  return run(res, "getMyLoyaltyHistory", () =>
    getLoyaltyHistory(userId, req.query),
  );
};

// ==================== CHAT ====================

export const getCustomerConversations = (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return unauthorized(res);

  return run(res, "getCustomerConversations", () =>
    getMyConversations(userId, req.query),
  );
};

export const createConversation = (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return unauthorized(res);

  return run(
    res,
    "createConversation",
    () => startConversation(userId, req.body),
    201,
  );
};

export const getConversationMessagesForCustomer = (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return unauthorized(res);

  return run(res, "getConversationMessagesForCustomer", () =>
    getConversationMessages(userId, req.params.conversationId, req.query),
  );
};

export const sendCustomerMessage = (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return unauthorized(res);

  return run(
    res,
    "sendCustomerMessage",
    () => sendMessage(userId, req.params.conversationId, req.body),
    201,
  );
};

export const markCustomerConversationRead = (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return unauthorized(res);

  return run(res, "markCustomerConversationRead", () =>
    markConversationRead(userId, req.params.conversationId),
  );
};

// ==================== AI RECOMMENDATIONS ====================

export const requestHairstyleRecommendation = (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return unauthorized(res);

  return run(
    res,
    "requestHairstyleRecommendation",
    () => createHairstyleRecommendation(userId, req.body),
    201,
  );
};

export const getMyHairstyleRecommendations = (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return unauthorized(res);

  return run(res, "getMyHairstyleRecommendations", () =>
    getMyHairstyleRequests(userId, req.query),
  );
};

export const getRecommendedSalonList = (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return unauthorized(res);

  return run(res, "getRecommendedSalonList", () =>
    getRecommendedSalons(userId, res.locals.validatedQuery ?? req.query),
  );
};

export const getRecommendedBarberList = (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return unauthorized(res);

  return run(res, "getRecommendedBarberList", () =>
    getRecommendedBarbers(userId, res.locals.validatedQuery ?? req.query),
  );
};

export const getRecommendedServiceList = (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return unauthorized(res);

  return run(res, "getRecommendedServiceList", () =>
    getRecommendedServices(userId, res.locals.validatedQuery ?? req.query),
  );
};

export const getMyRecommendations = (req, res) => {
  const userId = getAuthUserId(req);
  if (!userId) return unauthorized(res);

  return run(res, "getMyRecommendations", () =>
    getAllRecommendations(userId, res.locals.validatedQuery ?? req.query),
  );
};

// ==========================================
// Get Salon Opening Hours
// ==========================================

export const getSalonOpeningHours = async (req, res) => {
  try {
    const { branchId } = req.params;

    const data = await getSalonOpeningHoursService(branchId);

    return res.status(200).json({
      success: true,
      message: "Salon opening hours fetched successfully",
      data,
    });
  } catch (error) {
    return handleError(res, error, "getSalonOpeningHours");
  }
};

export const getAllServices = async (req, res) => {
  try {
    const { page = 1, limit = 10 } = req.query;

    const data = await getAllServicesService(page, limit);

    return res.status(200).json({
      success: true,
      message: "Services fetched successfully",
      data,
    });
  } catch (error) {
    return handleError(res, error, "getAllServices");
  }
};

export const searchServices = async (req, res) => {
  try {
    const { q, page = 1, limit = 10 } = req.query;

    const data = await searchServicesService(q, page, limit);

    return res.status(200).json({
      success: true,
      message: "Services searched successfully",
      data,
    });
  } catch (error) {
    return handleError(res, error, "searchServices");
  }
};

export const getServicesByCategory = async (req, res) => {
  try {
    const { categoryId } = req.params;
    const { page = 1, limit = 10 } = req.query;

    const data = await getServicesByCategoryService(categoryId, page, limit);

    return res.status(200).json({
      success: true,
      message: "Category services fetched successfully",
      data,
    });
  } catch (error) {
    return handleError(res, error, "getServicesByCategory");
  }
};

export const getServicePrice = async (req, res) => {
  try {
    const { serviceId } = req.params;

    const data = await getServicePriceService(serviceId);

    return res.status(200).json({
      success: true,
      message: "Service price fetched successfully",
      data,
    });
  } catch (error) {
    return handleError(res, error, "getServicePrice");
  }
};

export const getBarberRating = async (req, res) => {
  try {
    const { barberId } = req.params;

    const data = await getBarberRatingService(barberId);

    return res.status(200).json({
      success: true,
      message: "Barber rating fetched successfully",
      data,
    });
  } catch (error) {
    return handleError(res, error, "getBarberRating");
  }
};

export const getBarberAvailabilityStatus = async (req, res) => {
  try {
    const { barberId } = req.params;

    const data = await getBarberAvailabilityStatusService(barberId);

    return res.status(200).json({
      success: true,
      message: "Barber availability status fetched successfully",
      data,
    });
  } catch (error) {
    return handleError(res, error, "getBarberAvailabilityStatus");
  }
};


export const createBreakReminder = async (req, res) => {
  try {
    const data = await setBreakReminder(req.user.id, req.params.barberId);

    return res.status(201).json({
      success: true,
      message: "We will notify you when the barber is back",
      data,
    });
  } catch (error) {
    if (["BARBER_NOT_FOUND", "NOT_ON_BREAK"].includes(error.message)) {
      return res.status(error.statusCode).json({
        success: false,
        error: {
          code: error.message,
          message:
            error.message === "NOT_ON_BREAK"
              ? "The barber is not on a break right now"
              : "Barber not found",
        },
      });
    }
    return handleError(res, error, "createBreakReminder");
  }
};

export const getAvailableDates = async (req, res) => {
  try {
    const { barberId } = req.params;
    const { serviceIds, days = 30 } = req.query;

    const data = await fetchAvailableDates(
      barberId,
      serviceIds,
      days,
    );

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getAvailableSlots = async (req, res) => {
  try {
    const { barberId } = req.params;
    const { date, serviceIds } = req.query;

    const data = await fetchAvailableSlots(
      barberId,
      date,
      serviceIds,
    );

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.message,
    });
  }
};


export const checkSlotAvailability = (req, res) =>
  run(res, "checkSlotAvailability", () =>
    checkSlotAvailabilityService(req.params.barberId, req.query),
  );

export const getSuggestedSlots = (req, res) =>
  run(res, "getSuggestedSlots", () =>
    getSuggestedSlotsService(req.params.barberId, req.query),
  );
