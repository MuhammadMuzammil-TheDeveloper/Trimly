import crypto from "node:crypto";
import WhatsAppReminder from "../model/whatsappReminderModel.js";

export const verifyWhatsAppWebhook = (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];

  if (
    mode === "subscribe" &&
    token === process.env.WHATSAPP_VERIFY_TOKEN
  ) {
    console.log("WhatsApp webhook verified successfully");
    return res.status(200).send(challenge);
  }

  return res.sendStatus(403);
};

const verifySignature = (rawBody, signature) => {
  const appSecret = process.env.META_APP_SECRET;

  if (!appSecret || !signature || !rawBody) {
    return false;
  }

  const expectedSignature =
    "sha256=" +
    crypto
      .createHmac("sha256", appSecret)
      .update(rawBody)
      .digest("hex");

  const expected = Buffer.from(expectedSignature);
  const received = Buffer.from(signature);

  return (
    expected.length === received.length &&
    crypto.timingSafeEqual(expected, received)
  );
};

export const receiveWhatsAppWebhook = async (req, res) => {
  const signature = req.headers["x-hub-signature-256"];

  if (!verifySignature(req.body, signature)) {
    return res.status(401).json({
      success: false,
      message: "Invalid webhook signature",
    });
  }

  try {
    const body = JSON.parse(req.body.toString());

    if (body.object === "whatsapp_business_account") {
      for (const entry of body.entry || []) {
        for (const change of entry.changes || []) {
          const value = change.value || {};

          for (const message of value.messages || []) {
            console.log("Incoming WhatsApp message received");
          }

          for (const status of value.statuses || []) {
            const update = {
              deliveryStatus: status.status,
            };

            if (status.status === "failed") {
              update.deliveryError = JSON.stringify(
                status.errors || [],
              );
            }

            await WhatsAppReminder.findOneAndUpdate(
              { messageId: status.id },
              { $set: update },
            );

            console.log(
              `WhatsApp delivery status: ${status.status}`,
            );
          }
        }
      }
    }

    return res.sendStatus(200);
  } catch (error) {
    console.error("WhatsApp webhook error:", error.message);
    return res.sendStatus(400);
  }
};