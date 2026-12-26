const createRateLimiter = ({
  windowMs,
  max,
  message = 'Too many requests. Please try again later.',
  keyPrefix = 'global',
  keyGenerator,
  skip,
}) => {
  const hits = new Map();

  // Periodically remove expired entries so memory stays bounded
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (now >= entry.resetAt) {
        hits.delete(key);
      }
    }
  }, Math.max(windowMs, 60000));

  // Do not keep Node alive solely for this timer during shutdown
  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  return function rateLimitMiddleware(req, res, next) {
    if (req.method === 'OPTIONS') {
      return next();
    }

    if (typeof skip === 'function' && skip(req)) {
      return next();
    }

    const now = Date.now();
    const rawKey =
      typeof keyGenerator === 'function'
        ? keyGenerator(req)
        : req.ip || req.socket?.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${rawKey}`;

    let entry = hits.get(key);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }

    entry.count += 1;

    const remaining = Math.max(0, max - entry.count);
    const resetSeconds = Math.ceil((entry.resetAt - now) / 1000);

    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > max) {
      res.setHeader('Retry-After', String(Math.max(1, resetSeconds)));
      return res.status(429).json({ error: message });
    }

    return next();
  };
};

module.exports = { createRateLimiter };