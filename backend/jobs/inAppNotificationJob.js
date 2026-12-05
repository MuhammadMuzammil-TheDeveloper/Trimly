
import cron from "node-cron";
import {
  processDueNotifications,
} from "../services/notification/notificationService.js";

let notificationJob;

export const startInAppNotificationJob = () => {
  if (notificationJob) {
    return;
  }

  notificationJob = cron.schedule(
    "* * * * *",
    async () => {
      try {
        await processDueNotifications();
      } catch (error) {
        console.error(
          "In-app notification cron error:",
          error
        );
      }
    }
  );

  console.log("In-app notification cron job started");
};
