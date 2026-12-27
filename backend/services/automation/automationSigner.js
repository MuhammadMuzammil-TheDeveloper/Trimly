import crypto from "crypto";

// Signature = HMAC-SHA256(secret, "<timestamp>.<raw body>") as hex. The raw
// bytes are signed, so the other side checks exactly what was sent.
export const signBody = (secret, timestamp, rawBody) =>
  crypto.createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");

const sameText = (a, b) => {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
};

export const isValidSignature = (secret, timestamp, rawBody, signature, toleranceMs, now = Date.now()) => {
  if (!secret || !timestamp || !signature) return false;
  if (!(Math.abs(now - Number(timestamp)) < toleranceMs)) return false;
  return sameText(signBody(secret, timestamp, rawBody), signature);
};

export const isSameSecret = (expected, given) =>
  Boolean(expected) && Boolean(given) && sameText(expected, given);
