import * as barberProfileRepository from "../../repository/barberProfileRepository.js";

// What the app needs to reopen the slot screen with the customer's selection,
// after a booking or queue entry ends without an appointment.
// barberUserId is the User id stored on bookings and queue entries.
export const getRebookInfo = async ({
  barberId,
  branchId,
  bookingDate,
  serviceIds,
}) => {
  const profile = await barberProfileRepository.findProfileByUserId(barberId);

  return {
    salonId: String(branchId),
    barberId: profile ? String(profile._id) : null,
    date: new Date(bookingDate).toISOString().slice(0, 10),
    serviceIds: serviceIds.map(String),
  };
};
