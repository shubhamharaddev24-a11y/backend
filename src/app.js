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

// Dynamic allowed origins for production and local environments
const allowedOrigins = [
  'https://creaonnect.com',
  'https://www.creaonnect.com',
  env.FRONTEND_URL,
  'http://localhost:5173',
  'http://localhost:3000'
].filter(Boolean);

const corsOptions = {
  origin: (origin, callback) => {
    // Allow server-to-server, health check, curl or postman requests without origin
    if (!origin) return callback(null, true);
    const cleanOrigin = origin.replace(/\/$/, '');
    const isAllowed =
      allowedOrigins.some(o => o && o.replace(/\/$/, '') === cleanOrigin) ||
      /^https:\/\/[a-z0-9-]+-shubham-harads-projects\.vercel\.app$/i.test(cleanOrigin) ||
      /^https:\/\/creaonnect[a-z0-9-]*\.vercel\.app$/i.test(cleanOrigin) ||
      /^https:\/\/frontend-[a-z0-9-]+\.vercel\.app$/i.test(cleanOrigin);
    if (isAllowed) {
      return callback(null, true);
    }
    return callback(new ApiError(403, `Origin ${origin} not allowed by CORS`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
};


// Import routes
const routes = require('./routes');

// Initialize express app
const app = express();

// Ensure DB connection is ready before handling serverless/local requests
app.use(async (req, res, next) => {
  if (req.path === '/health') return next();
  try {
    await connectDB();
    next();
  } catch (err) {
    next(new ApiError(503, 'Database connection temporarily unavailable. Please try again.'));
  }
});

// Trust proxy for rate limiting
app.set('trust proxy', 1);

// Security middleware
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" }
}));

// Compression middleware
app.use(compression());

// CORS configuration
app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

// Rate limiting
const limiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_MAX_REQUESTS,
  message: {
    error: 'Too many requests from this IP, please try again later.'
  },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api', limiter);

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Data sanitization against NoSQL query injection
app.use(mongoSanitize());

// Logging middleware
if (env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
} else {
  app.use(morgan('combined'));
}

// Health check endpoint
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'OK',
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

// Static uploads serving
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));
app.use('/uploads', express.static(path.join(__dirname, '../public/uploads')));
if (process.env.NODE_ENV === 'production') {
  app.use('/uploads', express.static('/tmp/public/uploads'));
}

// API routes
app.use('/api', routes);

// 404 handler
app.use('*', (req, res, next) => {
  next(new ApiError(404, `Route ${req.originalUrl} not found`));
});

// Global error handler
app.use(globalErrorHandler);

module.exports = app;
