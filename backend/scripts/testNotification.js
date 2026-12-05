import mongoose from "mongoose";
import { setServers } from "node:dns";
import path from "node:path";
import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

import Notification from "../model/notificationModel.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load root Trimly/.env
dotenv.config({
  path: path.resolve(__dirname, "../../.env"),
});

const REQUIRED_DB_NAME = "trimly_dev";

const CUSTOMER_USER_ID = "6b0fc51969029fb051af4639";
const BOOKING_ID = "6b13caa47a07ed3fa6168138";

const testNotification = async () => {
  try {
    if (!process.env.MONGO_URI) {
      throw new Error("MONGO_URI missing in .env");
    }

    // Configure DNS
    setServers(["8.8.8.8", "1.1.1.1"]);

    // Check database name before connecting
    const match = process.env.MONGO_URI.match(
      /^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]*)/
    );

    const dbName = match
      ? decodeURIComponent(match[1])
      : null;

    if (dbName !== REQUIRED_DB_NAME) {
      throw new Error(
        `Safety stop: Expected ${REQUIRED_DB_NAME}, received ${dbName}`
      );
    }

    // Validate ObjectIds
    if (
      !mongoose.isValidObjectId(CUSTOMER_USER_ID) ||
      !mongoose.isValidObjectId(BOOKING_ID)
    ) {
      throw new Error("Replace CUSTOMER_USER_ID and BOOKING_ID with actual MongoDB ObjectIds");
    }

    await mongoose.connect(process.env.MONGO_URI);

    console.log("MongoDB Connected:", mongoose.connection.name);

    if (mongoose.connection.name !== REQUIRED_DB_NAME) {
      throw new Error("Unexpected database connected");
    }

    const notification = await Notification.create({
      userId: CUSTOMER_USER_ID,
      bookingId: BOOKING_ID,
      type: "BOOKING_CONFIRMED",
      title: "Booking Confirmed",
      message: "Your appointment has been confirmed.",
      status: "SENT",
      isRead: false,
    });

    console.log("\nNotification created successfully:");
    console.log(notification);

  } catch (error) {
    console.error("\nNotification Test Failed:");
    console.error(error.message);
    process.exitCode = 1;

  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
      console.log("\nMongoDB Disconnected");
    }
  }
};

testNotification();