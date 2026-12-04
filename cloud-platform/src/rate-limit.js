function createRateLimiter({ windowMs = 60_000, max = 120, maxKeys = 10_000, now = Date.now } = {}) {
  if (!Number.isInteger(windowMs) || windowMs < 1) throw new TypeError("windowMs must be a positive integer");
  if (!Number.isInteger(max) || max < 1) throw new TypeError("max must be a positive integer");
  if (!Number.isInteger(maxKeys) || maxKeys < 2) throw new TypeError("maxKeys must be an integer of at least 2");

  const buckets = new Map();
  let lastSweep = 0;
  return function rateLimit(req, res, next) {
    const current = now();
    if (current - lastSweep >= windowMs) {
      for (const [key, bucket] of buckets) {
        if (bucket.resetAt <= current) buckets.delete(key);
      }
      lastSweep = current;
    }

    let key = req.ip || req.socket?.remoteAddress || "unknown";
    if (!buckets.has(key) && buckets.size >= maxKeys - 1) {
      // Bound memory under high-cardinality traffic. Unknown new clients share
      // one conservative bucket rather than evicting active clients' limits.
      key = "__rate_limit_overflow__";
    }

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= current) {
      bucket = { count: 0, resetAt: current + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    res.set("RateLimit-Limit", String(max));
    res.set("RateLimit-Remaining", String(Math.max(0, max - bucket.count)));
    res.set("RateLimit-Reset", String(Math.ceil(bucket.resetAt / 1000)));
    if (bucket.count > max) {
      res.set("Retry-After", String(Math.max(1, Math.ceil((bucket.resetAt - current) / 1000))));
      return res.status(429).json({ error: "rate_limit_exceeded" });
    }
    return next();
  };
}
module.exports = { createRateLimiter };
