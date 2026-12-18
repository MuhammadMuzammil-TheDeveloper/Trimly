
import mongoose from "mongoose";
import Favorite from "../model/favoriteModel.js";
import Branch from "../model/branchModel.js";
import { approvedBranchFilter } from "../config/branchVisibility.js";
import BarberProfile from "../model/barberProfileModel.js";

// A barber of a salon that is not approved is not public.
const onlyApprovedSalons = async (barbers) => {
  const ids = barbers.map((b) => b.currentBranchId).filter(Boolean);
  if (!ids.length) return [];
  const approved = await Branch.find({
    $and: [{ _id: { $in: ids }, deletedAt: null }, approvedBranchFilter()],
  })
    .select("_id")
    .lean();
  const ok = new Set(approved.map((b) => String(b._id)));
  return barbers.filter((b) => b.currentBranchId && ok.has(String(b.currentBranchId)));
};

export const findBarberById = async (barberId) => {
  const barber = await BarberProfile.findOne({
    _id: barberId,
    deletedAt: null,
  }).lean();
  return barber ? (await onlyApprovedSalons([barber]))[0] ?? null : null;
};

export const findSalonById = async (branchId) => {
  return Branch.findOne({
    $and: [{ _id: branchId, deletedAt: null }, approvedBranchFilter()],
  }).lean();
};

export const findFavoritesByType = async (
  customerId,
  itemType
) => {
  return Favorite.find({
    customerId,
    itemType,
  })
    .sort({ createdAt: -1 })
    .lean();
};

export const findAllFavorites = async (customerId) => {
  return Favorite.find({ customerId })
    .sort({ createdAt: -1 })
    .lean();
};

export const addFavorite = async (
  customerId,
  itemId,
  itemType
) => {
  return Favorite.findOneAndUpdate(
    { customerId, itemId, itemType },
    {
      $setOnInsert: {
        customerId,
        itemId,
        itemType,
      },
    },
    {
      upsert: true,
      returnDocument: "after",
      runValidators: true,
    }
  ).lean();
};

export const removeFavorite = async (
  customerId,
  itemId,
  itemType
) => {
  return Favorite.findOneAndDelete({
    customerId,
    itemId,
    itemType,
  }).lean();
};


export const getBarberDetails = async (ids) => {
  if (ids.length === 0) return [];

  const barbers = await BarberProfile.find({
    _id: { $in: ids },
    deletedAt: null,
  })
    .populate("userId", "name email profilePhoto")
    .lean();
  return onlyApprovedSalons(barbers);
};


export const getSalonDetails = async (ids) => {
  if (ids.length === 0) return [];

  return Branch.find({
    $and: [{ _id: { $in: ids }, deletedAt: null }, approvedBranchFilter()],
  })
    .select("-photos -reviewHistory -rejectionReason -createRequestKey")
    .lean();
};
