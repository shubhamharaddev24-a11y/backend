// app.js
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const mongoSanitize = require('express-mongo-sanitize');
const path = require('path');
const env = require('./config/env');

const connectDB = require('./config/db');
const globalErrorHandler = require('./middlewares/error.middleware');
const ApiError = require('./utils/ApiError');

// Strict allowed origins (no broad wildcard for arbitrary *.vercel.app projects)
const allowedOrigins = [
  'https://coregig.in',
  'https://www.coregig.in',
  'https://frontend-smoky-eight-54.vercel.app',
  env.FRONTEND_URL,
  ...(env.NODE_ENV !== 'production' ? ['http://localhost:5173', 'http://localhost:3000'] : [])
].filter(Boolean);

const corsOptions = {
  origin: (origin, callback) => {
    // Allow server-to-server, health check, curl or mobile app requests without Origin header
    if (!origin) return callback(null, true);
    const cleanOrigin = origin.replace(/\/$/, '');
    const isAllowed =
      allowedOrigins.some(o => o && o.replace(/\/$/, '') === cleanOrigin) ||
      /^https:\/\/[a-z0-9-]+-shubham-harads-projects\.vercel\.app$/i.test(cleanOrigin) ||
      (env.NODE_ENV !== 'production' && /^http:\/\/localhost:(5173|3000)$/i.test(cleanOrigin));
    if (isAllowed) {
      return callback(null, true);
    }
    return callback(new ApiError(403, 'Origin not allowed by CORS'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  maxAge: 600
};

// Import routes
const routes = require('./routes');

// Initialize express app
const app = express();

// Hide Express signature
app.disable('x-powered-by');

// Trust proxy for accurate IP rate limiting behind Vercel/load balancers
app.set('trust proxy', 1);

// Security HTTP headers (applied first, before any DB call or route)
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  frameguard: { action: 'deny' },
  hsts: {
    maxAge: 63072000,
    includeSubDomains: true,
    preload: true
  }
}));

// Compression middleware
app.use(compression());

// CORS configuration
app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

// Global API rate limiting (protects DB before connectDB runs)
const limiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_MAX_REQUESTS,
  message: {
    success: false,
    message: 'Too many requests from this IP, please try again later.'
  },
  standardHeaders: true,
  legacyHeaders: false
});
app.use('/api', limiter);

// Body parsing middleware (capped to prevent JSON memory DoS; keep rawBody for Razorpay webhook HMAC verification)
app.use(express.json({
  limit: '2mb',
  verify: (req, res, buf) => {
    if (req.originalUrl && req.originalUrl.startsWith('/api/bookings/razorpay/webhook')) {
      req.rawBody = Buffer.from(buf);
    }
  }
}));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// Data sanitization against NoSQL query injection ($gt, $ne, dot notation)
app.use(mongoSanitize({ replaceWith: '_' }));

// Logging middleware
if (env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
} else {
  app.use(morgan('combined'));
}

// Health check endpoint (does not require DB)
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'OK',
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

// Static uploads serving (ignore dotfiles, no directory listings)
const staticOpts = { dotfiles: 'ignore', index: false, maxAge: '7d' };
app.use('/uploads', express.static(path.join(__dirname, '../uploads'), staticOpts));
app.use('/uploads', express.static(path.join(__dirname, '../public/uploads'), staticOpts));
if (process.env.NODE_ENV === 'production') {
  app.use('/uploads', express.static('/tmp/public/uploads', staticOpts));
}

// Ensure DB connection is ready before handling API routes
app.use('/api', async (req, res, next) => {
  try {
    await connectDB();
    next();
  } catch (err) {
    next(new ApiError(503, 'Database connection temporarily unavailable. Please try again.'));
  }
});

// API routes
app.use('/api', routes);

// 404 handler
app.use('*', (req, res, next) => {
  next(new ApiError(404, `Route ${req.originalUrl} not found`));
});

// Global error handler
app.use(globalErrorHandler);

module.exports = app;
