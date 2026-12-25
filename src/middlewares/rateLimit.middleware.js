const rateLimit = require('express-rate-limit');

const createRateLimiter = (windowMs, max, message) => {
  return rateLimit({
    windowMs,
    max,
    message: {
      success: false,
      message: message || 'Too many requests from this IP, please try again later.'
    },
    standardHeaders: true,
    legacyHeaders: false
  });
};

// General API rate limiter
const generalLimiter = createRateLimiter(
  15 * 60 * 1000, // 15 minutes
  process.env.NODE_ENV === 'production' ? 500 : 5000,
  'Too many requests from this IP, please try again later.'
);

// Auth rate limiter (brute-force protection on login / register / password change)
const authLimiter = createRateLimiter(
  15 * 60 * 1000, // 15 minutes
  process.env.NODE_ENV === 'production' ? 15 : 100,
  'Too many authentication attempts, please try again after 15 minutes.'
);

// Contact & public booking form rate limiter (stops spam flooding DB & Gmail)
const contactLimiter = createRateLimiter(
  60 * 60 * 1000, // 1 hour
  process.env.NODE_ENV === 'production' ? 10 : 100,
  'Too many submissions from this IP, please try again later.'
);

// Payment submission rate limiter
const paymentLimiter = createRateLimiter(
  15 * 60 * 1000, // 15 minutes
  process.env.NODE_ENV === 'production' ? 10 : 100,
  'Too many payment requests, please try again shortly.'
);

// Media upload rate limiter
const uploadLimiter = createRateLimiter(
  15 * 60 * 1000, // 15 minutes
  process.env.NODE_ENV === 'production' ? 30 : 200,
  'Too many upload requests, please wait a few minutes.'
);

module.exports = {
  generalLimiter,
  authLimiter,
  contactLimiter,
  paymentLimiter,
  uploadLimiter
};
