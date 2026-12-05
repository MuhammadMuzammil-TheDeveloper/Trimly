import cron from "node-cron";
import { runWhatsAppReminderCycle } from "../services/whatsapp/whatsappReminderService.js";

let isRunning = false;

export const startWhatsAppReminderJob = () => {
  const execute = async () => {
    if (isRunning) return;

    isRunning = true;

    try {
      await runWhatsAppReminderCycle();
    } catch (error) {
      console.error("WhatsApp reminder job error:", error);
    } finally {
      isRunning = false;
    }
  };

  // Server start hone par ek baar immediately run hoga.
  execute();

  // Har minute pending reminders check honge.
  cron.schedule("* * * * *", execute);

  console.log("WhatsApp reminder cron job started");
};