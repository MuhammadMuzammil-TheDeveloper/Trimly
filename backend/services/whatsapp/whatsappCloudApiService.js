const normalizePhoneNumber = (phone) => {
  let number = String(phone || "").replace(/\D/g, "");

  if (number.startsWith("0")) {
    number = `92${number.slice(1)}`;
  }

  if (!number || number.length < 8 || number.length > 15) {
    throw new Error("INVALID_WHATSAPP_PHONE_NUMBER");
  }

  return number;
};

export const sendWhatsAppTemplate = async (phone, parameters = []) => {
  const {
    WHATSAPP_ACCESS_TOKEN,
    WHATSAPP_PHONE_NUMBER_ID,
    WHATSAPP_TEMPLATE_NAME,
    WHATSAPP_TEMPLATE_LANGUAGE,
    WHATSAPP_API_VERSION,
  } = process.env;

  if (
    !WHATSAPP_ACCESS_TOKEN ||
    !WHATSAPP_PHONE_NUMBER_ID ||
    !WHATSAPP_TEMPLATE_NAME
  ) {
    throw new Error("WHATSAPP_ENVIRONMENT_NOT_CONFIGURED");
  }

  const to = normalizePhoneNumber(phone);

  const url = `https://graph.facebook.com/${
    WHATSAPP_API_VERSION || "v23.0"
  }/${WHATSAPP_PHONE_NUMBER_ID}/messages`;

  const payload = {
    messaging_product: "whatsapp",
    recipient_type: "individual",
    to,
    type: "template",
    template: {
      name: WHATSAPP_TEMPLATE_NAME,
      language: {
        code: WHATSAPP_TEMPLATE_LANGUAGE || "en",
      },
      components: [
        {
          type: "body",
          parameters: parameters.map((value) => ({
            type: "text",
            text: String(value),
          })),
        },
      ],
    },
  };

  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${WHATSAPP_ACCESS_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const result = await response.json();

  if (!response.ok) {
    console.error("WhatsApp API error:", result);
    throw new Error(
      result.error?.message || "WHATSAPP_MESSAGE_FAILED",
    );
  }

  const messageId = result.messages?.[0]?.id;

  if (!messageId) {
    throw new Error("WHATSAPP_MESSAGE_ID_NOT_RETURNED");
  }

  return {
    messageId,
    response: result,
  };
};