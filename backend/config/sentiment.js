export const SENTIMENTS = Object.freeze({
  POSITIVE: "POSITIVE",
  NEUTRAL: "NEUTRAL",
  NEGATIVE: "NEGATIVE",
  PENDING: "PENDING",
});

export const ALL_SENTIMENTS = Object.values(SENTIMENTS);

// Where a label came from. RATING: no comment, so the stars decided.
// AI_RATING: the comment was neutral and the stars tipped it.
export const SENTIMENT_SOURCES = Object.freeze({
  AI: "AI",
  RATING: "RATING",
  AI_RATING: "AI_RATING",
});

// P4-42 owner alert (SRS FR-AI-5, BR-7; rc3 D2).
export const SENTIMENT_RULES = Object.freeze({
  WINDOW_DAYS: 7,
  // Rule A: this many negative reviews inside one window.
  NEGATIVE_COUNT: 3,
  // Rule B: both windows need this many analysed reviews, and the current mean
  // must be at most DECLINE_FACTOR times the previous mean (a 20% drop).
  MIN_REVIEWS_PER_WINDOW: 3,
  DECLINE_FACTOR: 0.8,
  COOLDOWN_HOURS: 24,
  SCORES: Object.freeze({ POSITIVE: 1, NEUTRAL: 0.5, NEGATIVE: 0 }),
  ALERT_RULES: Object.freeze({ THREE_NEGATIVE: "THREE_NEGATIVE", DECLINE: "DECLINE" }),
  EMAIL_MAX_ATTEMPTS: 3,
});

export const SENTIMENT_AI = Object.freeze({
  API_URL: "https://api.deepinfra.com/v1/openai/chat/completions",
  DEFAULT_MODEL: "Qwen/Qwen2.5-72B-Instruct",
  TIMEOUT_MS: 10000,
  // Two retries inside one call for transient errors (network, 429, 5xx).
  CALL_RETRIES: 2,
  CALL_RETRY_DELAYS_MS: Object.freeze([500, 1500]),
  // Scheduled attempts for one review, with growing gaps. Then it stays PENDING.
  MAX_ATTEMPTS: 5,
  RETRY_DELAYS_MINUTES: Object.freeze([1, 5, 15, 60]),
  NOT_CONFIGURED_RETRY_MINUTES: 10,
  LEASE_SECONDS: 120,
  BATCH_SIZE: 10,
  MAX_COMMENT_CHARS: 1000,
});

// Off by default. When on, new and edited reviews get their sentiment.
export const isSentimentEnabled = () =>
  String(process.env.M7_SENTIMENT_ENABLED ?? "false").toLowerCase() === "true";

// Owner alerts are only started by reviews written after this time, so old
// reviews never alert during a rollout. Empty: alerts are off.
export const sentimentAlertFrom = () => {
  const value = process.env.M7_SENTIMENT_FROM;
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
};

// Read each time so tests and restarts see the current values.
export const sentimentSettings = () => ({
  apiKey: process.env.DEEPINFRA_API_KEY || "",
  model: process.env.DEEPINFRA_MODEL || SENTIMENT_AI.DEFAULT_MODEL,
});
