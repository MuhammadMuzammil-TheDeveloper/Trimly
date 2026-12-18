// Minimal in-memory rate limiter (per IP + route). No extra dependency.
// Note: counters live in process memory, so they reset on restart and are
// not shared between multiple server instances.
export const rateLimit = ({ windowMs, max, code = "TOO_MANY_REQUESTS" }) => {
  const hits = new Map();

  // Drop expired entries so the map cannot grow forever.
  const cleaner = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) {
      if (entry.resetAt <= now) hits.delete(key);
    }
  }, windowMs);
  cleaner.unref();

  return (req, res, next) => {
    const now = Date.now();
    const key = `${req.ip}:${req.baseUrl}${req.path}`;
    let entry = hits.get(key);

    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }

    entry.count += 1;

    if (entry.count > max) {
      const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
      res.set("Retry-After", String(retryAfter));
      return res.status(429).json({
        success: false,
        error: {
          code,
          message: `Too many requests. Try again in ${retryAfter} seconds.`,
        },
      });
    }

    next();
  };
};

// 10 attempts per 15 minutes for credential / OTP / reset endpoints.
export const strictAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
});

// Refresh is called automatically by the app, so allow more.
export const refreshLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
});
