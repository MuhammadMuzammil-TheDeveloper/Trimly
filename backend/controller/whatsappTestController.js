import mongoose from "mongoose";
import WhatsAppReminder from "../model/whatsappReminderModel.js";
import { sendWhatsAppTemplate } from "../services/whatsapp/whatsappCloudApiService.js";

import { triggerReminderForTesting } from "../services/whatsapp/whatsappReminderService.js";
export const sendWhatsAppTestMessage = async (req, res) => {
  if (process.env.NODE_ENV === "production") {
    return res.sendStatus(404);
  }

  try {
    const { to, parameters } = req.body;

    if (!to || !Array.isArray(parameters) || parameters.length !== 6) {
      return res.status(400).json({
        success: false,
        message: "Phone number and exactly 6 template parameters are required",
      });
    }

    const result = await sendWhatsAppTemplate(to, parameters);

    return res.status(200).json({
      success: true,
      message: "WhatsApp template message accepted",
      data: {
        messageId: result.messageId,
      },
    });
  } catch (error) {
    console.error("WhatsApp test error:", error.message);

    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const getWhatsAppReminderLogs = async (req, res) => {
  if (process.env.NODE_ENV === "production") {
    return res.sendStatus(404);
  }

  try {
    const { bookingId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(bookingId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid booking ID",
      });
    }

    const reminders = await WhatsAppReminder.find({ bookingId })
      .sort({ scheduledAt: 1 })
      .lean();

    return res.status(200).json({
      success: true,
      data: reminders,
    });
  } catch (error) {
    console.error("Reminder logs error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

export const triggerWhatsAppReminderTest = async (req, res) => {
  if (process.env.NODE_ENV === "production") {
    return res.sendStatus(404);
  }

  try {
    const result = await triggerReminderForTesting(
      req.params.bookingId,
      req.body.reminderType,
    );

    return res.status(200).json({
      success: true,
      message: "Reminder test processed",
      data: result,
    });
  } catch (error) {
    const statusCode =
      error.message === "BOOKING_NOT_CONFIRMED" ? 400 :
      error.message === "APPOINTMENT_ALREADY_PASSED" ? 400 :
      error.message === "INVALID_REMINDER_TYPE" ? 400 : 500;

    return res.status(statusCode).json({
      success: false,
      message: error.message,
    });
  }
};