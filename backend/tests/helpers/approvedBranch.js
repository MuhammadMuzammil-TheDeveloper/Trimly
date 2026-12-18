import mongoose from "mongoose";

// Customers can only reach APPROVED salons. Tests that build barbers and
// services around a bare branch id use this to register that salon as approved.
export const insertApprovedBranch = (_id, extra = {}) =>
  mongoose.connection.collection("branches").updateOne(
    { _id },
    {
      $setOnInsert: {
        name: "Test Salon",
        ownerId: new mongoose.Types.ObjectId(),
        approvalStatus: "APPROVED",
        isOpen: true,
        deletedAt: null,
        ...extra,
      },
    },
    { upsert: true },
  );
