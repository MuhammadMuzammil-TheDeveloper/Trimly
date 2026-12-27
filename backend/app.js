
import "./config/env.js";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import http from "http";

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

const app = express();
const httpServer = http.createServer(app);

app.use(helmet());
app.use(cors());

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
  res.status(200).json({
    success: true,
    message: "Trimly API is live and running!",
  });
});

const PORT = process.env.PORT || 5000;

connectDB()
  .then(() => {
    initializeSocket(httpServer);

    startInAppNotificationJob();
    startCronJobs();

    httpServer.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });
  })
  .catch((error) => {
    console.error("Server startup failed:", error);
    process.exit(1);
  });
