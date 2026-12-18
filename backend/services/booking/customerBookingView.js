import { findProfileByUserId } from "../../repository/barberProfileRepository.js";

// Adds the contract's screen fields to customer booking reads. Every stored
// field (statusId, populated branchId and barberId) is kept for older screens.
// No `status` field is added: the app reads booking.status as a string.
export const presentBookings = async (bookings) => {
  const profiles = new Map();
  const profileIdOf = async (userId) => {
    if (!userId) return null;
    const key = String(userId);
    if (!profiles.has(key)) {
      profiles.set(
        key,
        findProfileByUserId(userId).then((p) => p?._id ?? null),
      );
    }
    return profiles.get(key);
  };

  return Promise.all(
    bookings.map(async (booking) => ({
      ...booking,
      barberProfileId: await profileIdOf(
        booking.barberId?._id ?? booking.barberId,
      ),
      barberName: booking.barberId?.name ?? null,
      branchName: booking.branchId?.name ?? null,
    })),
  );
};
