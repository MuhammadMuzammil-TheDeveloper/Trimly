
import "./config/env.js";
import express from "express";
import { errorHandler, notFound } from "./middleware/errorHandler.js";
import cors from "cors";
import helmet from "helmet";
import http from "http";
import mongoose from "mongoose";

import connectDB from "./config/db.js";
import { initializeSocket } from "./config/socket.js";

import authRoutes from "./route/authRoute.js";
import customerRoute from "./route/customerRoute.js";
import bookingRoute from "./route/bookingRoute.js";
import barberRoute from "./route/barberRoute.js";
import reviewRoutes from "./route/reviewRoute.js";
import ownerRoute from "./route/ownerRoute.js";
import whatsappTestRoute from "./route/whatsappTestRoute.js";
import whatsappWebhookRoute from "./route/whatsappWebhookRoute.js";
import chatRoute from "./route/chatRoute.js";
import notificationRoute from "./route/notificationRoute.js";
import adminRoute from "./route/adminRoute.js";
import internalAutomationRoute from "./route/internalAutomationRoute.js";

import {
  startInAppNotificationJob,
} from "./jobs/inAppNotificationJob.js";
import { startCronJobs } from "./utils/cronJob.js";
import { startWhatsAppReminderJob } from "./jobs/whatsappReminderJob.js";

const missing = ["MONGO_URI", "JWT_ACCESS_SECRET"].filter(
  (name) => !process.env[name],
);
if (missing.length > 0) {
  console.error(`Missing required settings: ${missing.join(", ")}`);
  process.exit(1);
}

const app = express();
const httpServer = http.createServer(app);

app.use(helmet());
// CORS_ORIGINS="https://admin.example.com,http://localhost:5173" limits which
// websites may call the API. The mobile app sends no Origin, so it is unaffected.
const allowedOrigins = (process.env.CORS_ORIGINS || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
app.use(cors(allowedOrigins.length > 0 ? { origin: allowedOrigins } : undefined));

// WhatsApp webhook before JSON middleware.
app.use("/api/webhooks/whatsapp", whatsappWebhookRoute);

// n8n callback. Its signature covers the raw body, so it also comes first.
app.use("/api/internal/m7", internalAutomationRoute);

app.use(express.json());

app.use("/api/whatsapp", whatsappTestRoute);
app.use("/api/customer", customerRoute);
app.use("/api/bookings", bookingRoute);
app.use("/api/barber", barberRoute);
app.use("/api/owner", ownerRoute);
app.use("/api/reviews", reviewRoutes);
app.use("/api/chat", chatRoute);
app.use("/api/notifications", notificationRoute);
app.use("/api/admin", adminRoute);

app.use("/auth", authRoutes);

app.get("/api/v1/health", (req, res) => {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({
      success: false,
      error: { code: "DATABASE_UNAVAILABLE", message: "Database is not connected" },
    });
  }
  res.status(200).json({
    success: true,
    message: "Trimly API is live and running!",
  });
});

app.use(notFound);
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

connectDB()
  .then(() => {
    initializeSocket(httpServer);

    startInAppNotificationJob();
    startCronJobs();
    startWhatsAppReminderJob();

    httpServer.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });
  })
  .catch((error) => {
    console.error("Server startup failed:", error);
    process.exit(1);
  });
