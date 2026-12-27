// M7 automation (n8n). The backend stores each event first, sends it to n8n
// signed, and n8n calls back so the backend sends the message itself.

export const M7 = Object.freeze({
  VERSION: 1,
  EVENT_TYPES: Object.freeze({
    LOYALTY_CREDITED: "LOYALTY_CREDITED",
    VISIT_COMPLETED: "VISIT_COMPLETED",
    SENTIMENT_ALERT_DUE: "SENTIMENT_ALERT_DUE",
  }),
  // "Three retries" = the first attempt plus up to three more.
  MAX_RETRIES: 3,
  RETRY_DELAYS_SECONDS: Object.freeze([30, 120, 600]),
  SEND_TIMEOUT_MS: 5000,
  // While one process sends an event, others leave it alone for this long.
  LEASE_SECONDS: 120,
  SIGNATURE_TOLERANCE_MS: 5 * 60 * 1000,
  // An event n8n accepted but never answered for is sent again after this.
  NO_CALLBACK_AFTER_MINUTES: 10,
  // P4-43: default wait before the review request (D3 of the contract).
  DEFAULT_REVIEW_DELAY_MINUTES: 120,
});

// Off by default. When on, the points confirmation is sent through n8n and the
// "visit completed" message no longer repeats the points.
export const isLoyaltyAutomationEnabled = () =>
  String(process.env.M7_LOYALTY_ENABLED ?? "false").toLowerCase() === "true";

// P4-43: the review request after a completed visit. Separate switch.
export const isReviewAutomationEnabled = () =>
  String(process.env.M7_REVIEW_ENABLED ?? "false").toLowerCase() === "true";

// 120 minutes normally; a labelled demo environment may use 2-5.
export const reviewDelayMinutes = () => {
  const value = Number(process.env.M7_REVIEW_DELAY_MINUTES);
  return Number.isFinite(value) && value >= 0 ? value : M7.DEFAULT_REVIEW_DELAY_MINUTES;
};

// Read each time so tests and restarts see the current values.
export const automationSettings = () => ({
  webhookUrl: process.env.N8N_LOYALTY_WEBHOOK_URL || "",
  reviewWebhookUrl: process.env.N8N_REVIEW_WEBHOOK_URL || "",
  // backend -> n8n
  webhookSecret: process.env.M7_WEBHOOK_SECRET || "",
  sharedSecret: process.env.M7_SHARED_SECRET || "",
  // n8n -> backend
  callbackSecret: process.env.M7_CALLBACK_SECRET || "",
  serviceToken: process.env.M7_SERVICE_TOKEN || "",
});

// Ledger rows older than this are never sent again by the reconcile job, so
// a rollout does not replay old awards. Empty: reconcile is off.
export const reconcileFrom = () => {
  const value = process.env.M7_RECONCILE_FROM;
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};
