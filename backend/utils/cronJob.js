import cron from "node-cron";
import Booking from "../model/bookingModel.js";
import Status from "../model/statusModel.js";
import Refund from "../model/refundModel.js";
import Payment from "../model/paymentModel.js";
import * as requestRepo from "../repository/scheduleUpdateRequestRepository.js";
import { runQueueCycle } from "../services/booking/queuePromotionService.js";
import { expireReschedules } from "../services/booking/barberRescheduleService.js";
import { processUnassignedBookings } from "../services/booking/unassignedBookingService.js";
import { autoMarkNoShows } from "../services/barber/barberOperationService.js";
import {
  deliverDueEvents,
  reconcileEvents,
} from "../services/automation/automationEventService.js";
import {
  notifyOffPeakCancelled,
  notifyOwnerOffPeakDeclined,
} from "../services/notification/notificationService.js";
import { restorePointsQuietly } from "../services/customer/loyaltyService.js";
import {
  analysePendingReviews,
  evaluateRecentBranches,
  retryFailedAlertEmails,
} from "../services/sentiment/sentimentService.js";
import { isSentimentEnabled, sentimentAlertFrom, sentimentSettings } from "../config/sentiment.js";

export const startCronJobs = () => {
  if (isSentimentEnabled()) {
    if (!sentimentSettings().apiKey) {
      console.warn("Sentiment is on but DEEPINFRA_API_KEY is empty: reviews with a comment stay pending.");
    }
    if (!sentimentAlertFrom()) {
      console.warn("Sentiment is on but M7_SENTIMENT_FROM is empty: owner alerts are off.");
    }
  }

  // Booking timers and the queue need a quick turnaround: every 10 seconds.
  let running = false;
  cron.schedule("*/10 * * * * *", async () => {
    if (running) return;
    running = true;
    try {
      await runQueueCycle();
      await expireReschedules();
    } catch (error) {
      console.error("Queue cron error:", error);
    } finally {
      running = false;
    }
  });

  // M7 automation: send due events to n8n and repair missed ones.
  cron.schedule("*/30 * * * * *", async () => {
    try {
      await deliverDueEvents();
    } catch (error) {
      console.error("M7 delivery cron error:", error.message);
    }
  });
  cron.schedule("*/5 * * * *", async () => {
    try {
      await reconcileEvents();
    } catch (error) {
      console.error("M7 reconcile cron error:", error.message);
    }
  });

  // M7 (P4-42): reviews that still wait for their sentiment (a failed call, a
  // restart), then the owner alerts: window turnover and failed emails.
  cron.schedule("* * * * *", async () => {
    try {
      await analysePendingReviews();
    } catch (error) {
      console.error("Sentiment cron error:", error.message);
    }
  });
  cron.schedule("*/5 * * * *", async () => {
    try {
      await evaluateRecentBranches();
      await retryFailedAlertEmails();
    } catch (error) {
      console.error("Sentiment alert cron error:", error.message);
    }
  });

  // Paid bookings of a barber who cannot serve them: remind the owner, then
  // cancel with a full refund 2 hours before the start.
  cron.schedule("* * * * *", async () => {
    try {
      await processUnassignedBookings();
    } catch (error) {
      console.error("Unassigned bookings cron error:", error);
    }
    try {
      await autoMarkNoShows();
    } catch (error) {
      console.error("Auto no-show cron error:", error);
    }
  });

  cron.schedule("* * * * *", async () => {
    try {
      const now = new Date();

      // Pre-fetch all required statuses to save DB queries
      const statusDocs = await Status.find({
        $or: [
          {
            type: "BOOKING",
            name: {
              $in: ["CANCELLED", "PENDING_BARBER_APPROVAL"],
            },
          },
          { type: "REFUND", name: "PENDING" },
          {
            type: "SCHEDULE_REQUEST",
            name: { $in: ["EXPIRED", "APPLIED", "PENDING_OWNER_APPROVAL"] },
          },
          { type: "SCHEDULE_DAY", name: { $in: ["REJECTED", "APPROVED"] } },
        ],
      });

      const getStatusId = (name, type = "BOOKING") => {
        const status = statusDocs.find(
          (s) => s.name === name && s.type === type,
        );
        if (!status)
          throw new Error(`Status ${name} (${type}) not found in DB`);
        return status._id;
      };

      // 2. Expire PENDING_BARBER_APPROVAL
      const offPeakBookings = await Booking.find({
        statusId: getStatusId("PENDING_BARBER_APPROVAL"),
        deletedAt: null,
      });

      for (const b of offPeakBookings) {
        const bookingDateTime = new Date(
          `${b.bookingDate.toISOString().split("T")[0]}T${b.startTime}:00.000+05:00`,
        );
        const oneHourBefore = new Date(
          bookingDateTime.getTime() - 60 * 60 * 1000,
        );
        if (now > oneHourBefore) {
          await Booking.findByIdAndUpdate(b._id, {
            statusId: getStatusId("CANCELLED"),
            isActive: false,
          });
          const payment = await Payment.findOne({ bookingId: b._id });
          if (payment) {
            await Refund.create({
              bookingId: b._id,
              paymentId: payment._id,
              amount: b.depositAmount,
              reason: "Barber failed to respond 1 hour before booking",
              statusId: getStatusId("PENDING", "REFUND"),
            });
          }
          await restorePointsQuietly(b._id, "Barber did not respond, deposit refunded");
          await notifyOffPeakCancelled(b);
          await notifyOwnerOffPeakDeclined(b, { byTimeout: true });
        }
      }

      // 3. SCHEDULE REQUEST: Auto-Expire after 7 days
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      const expiredRequests =
        await requestRepo.findExpiredRequests(sevenDaysAgo);

      const expiredOverallStatusId = getStatusId("EXPIRED", "SCHEDULE_REQUEST");
      const rejectedDayStatusId = getStatusId("REJECTED", "SCHEDULE_DAY");

      for (const req of expiredRequests) {
        req.requestedChanges.forEach((day) => {
          day.statusId = rejectedDayStatusId;
        });
        req.overallStatusId = expiredOverallStatusId;
        await req.save();
      }

      // 4. SCHEDULE REQUEST: Apply Approved Changes
      const readyRequests = await requestRepo.findReadyToApplyRequests(now);
      const appliedOverallStatusId = getStatusId("APPLIED", "SCHEDULE_REQUEST");

      for (const req of readyRequests) {
        for (const day of req.requestedChanges) {
          // Optimized: Status fetch ki zaroorat nahi, statusDocs se check karlo
          const dayStatus = statusDocs.find(
            (s) => s._id.toString() === day.statusId.toString(),
          );
          if (dayStatus && dayStatus.name === "APPROVED") {
            await requestRepo.upsertBarberSchedule(req.barberProfileId, {
              dayOfWeek: day.dayOfWeek,
              startTime: day.startTime,
              endTime: day.endTime,
              breakStart: day.breakStart,
              breakEnd: day.breakEnd,
              isWorkingDay: day.isWorkingDay,
              deletedAt: null,
            });
          }
        }
        req.overallStatusId = appliedOverallStatusId;
        await req.save();
      }

    } catch (error) {
      console.error("Cron Job Error:", error);
    }
  });
};