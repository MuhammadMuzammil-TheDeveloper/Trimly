
import mongoose from "mongoose";
import { setServers } from "dns";
import path from "node:path";
import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

import Status from "../model/statusModel.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({
  path: path.resolve(__dirname, "../../.env"),
});

const REQUIRED_DB_NAME = "trimly_dev";

const statuses = [
  {
    name: "PENDING_BARBER",
    type: "BOOKING",
    description: "Waiting for barber to accept booking",
  },
  {
    name: "PENDING_CUSTOMER",
    type: "BOOKING",
    description: "Waiting for customer deposit payment",
  },
  {
    name: "PENDING_CUSTOMER_RESCHEDULE",
    type: "BOOKING",
    description: "Waiting for customer reschedule response",
  },
  {
    name: "PENDING_BARBER_APPROVAL",
    type: "BOOKING",
    description: "Waiting for barber approval",
  },
  {
    name: "CONFIRMED",
    type: "BOOKING",
    description: "Booking confirmed",
  },
  {
    name: "IN_PROGRESS",
    type: "BOOKING",
    description: "Service in progress",
  },
  {
    name: "COMPLETED",
    type: "BOOKING",
    description: "Booking completed",
  },
  {
    name: "CANCELLED",
    type: "BOOKING",
    description: "Booking cancelled",
  },
  {
    name: "REJECTED",
    type: "BOOKING",
    description: "Booking rejected by barber",
  },
  {
    name: "EXPIRED",
    type: "BOOKING",
    description: "Booking request expired",
  },
  {
    name: "NO_SHOW",
    type: "BOOKING",
    description: "Customer did not arrive",
  },
  
  // PAYMENT
  { name: "PENDING", type: "PAYMENT", description: "Payment initiated" },
  { name: "SUCCESS", type: "PAYMENT", description: "Payment successful" },
  { name: "FAILED", type: "PAYMENT", description: "Payment failed" },

  // REFUND
  { name: "PENDING", type: "REFUND", description: "Refund initiated" },
  { name: "PROCESSED", type: "REFUND", description: "Refund completed" },

  // SCHEDULE_DAY
  { name: "PENDING", type: "SCHEDULE_DAY", description: "Day change pending" },
  { name: "APPROVED", type: "SCHEDULE_DAY", description: "Day approved" },
  { name: "REJECTED", type: "SCHEDULE_DAY", description: "Day rejected" },
  { name: "APPLIED", type: "SCHEDULE_DAY", description: "Day applied" },

  // SCHEDULE_REQUEST
  {
    name: "PENDING_OWNER_APPROVAL",
    type: "SCHEDULE_REQUEST",
    description: "Waiting for owner",
  },
  {
    name: "PARTIALLY_APPROVED",
    type: "SCHEDULE_REQUEST",
    description: "Some approved",
  },
  {
    name: "FULLY_APPROVED",
    type: "SCHEDULE_REQUEST",
    description: "All approved",
  },
  { name: "REJECTED", type: "SCHEDULE_REQUEST", description: "All rejected" },
  { name: "EXPIRED", type: "SCHEDULE_REQUEST", description: "7 days passed" },
  { name: "APPLIED", type: "SCHEDULE_REQUEST", description: "Applied" },

  // QUEUE
  { name: "WAITING", type: "QUEUE", description: "In queue" },
  { name: "PROMOTED", type: "QUEUE", description: "Promoted" },
  { name: "EXPIRED", type: "QUEUE", description: "Expired" },
];

function getDbNameFromUri(uri) {
  const match = uri.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]*)/);
  return match ? decodeURIComponent(match[1]) : null;
}

function assertSafeTargetBeforeConnect() {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI_MISSING");
  }

  const dbName = getDbNameFromUri(process.env.MONGO_URI);

  if (dbName !== REQUIRED_DB_NAME) {
    throw new Error(
      `SAFETY STOP: Expected ${REQUIRED_DB_NAME}, received ${dbName}`
    );
  }
}

function assertSafeTargetAfterConnect() {
  if (mongoose.connection.name !== REQUIRED_DB_NAME) {
    throw new Error("SAFETY STOP: Unexpected database connection");
  }
}

async function connect() {
  assertSafeTargetBeforeConnect();

  setServers(["8.8.8.8", "1.1.1.1"]);

  mongoose.set("autoIndex", false);

  await mongoose.connect(process.env.MONGO_URI);

  assertSafeTargetAfterConnect();

  console.log("Connected to database:", mongoose.connection.name);
}

async function seedStatuses() {
  console.log("\nStarting booking status seeder...\n");

  for (const status of statuses) {
    const result = await Status.updateOne(
      {
        name: status.name,
        type: status.type,
      },
      {
        $setOnInsert: {
          ...status,
          deletedAt: null,
        },
      },
      {
        upsert: true,
      }
    );

    if (result.upsertedCount > 0) {
      console.log(`CREATED: ${status.name}`);
    } else {
      console.log(`EXISTS: ${status.name}`);
    }
  }

  console.log("\nAll booking statuses checked successfully.");
}

async function main() {
  try {
    await connect();
    await seedStatuses();
  } catch (error) {
    console.error("Status seeder error:", error.message);
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect();
    }
  }
}

main();
