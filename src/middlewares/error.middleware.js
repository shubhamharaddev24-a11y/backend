const ApiError = require('../utils/ApiError');

const handleCastErrorDB = (err) => new ApiError(400, `Invalid ${err.path}: ${err.value}`);
const handleDuplicateFieldsDB = (err) => {
  const field = Object.keys(err.keyPattern || {})[0] || 'field';
  return new ApiError(409, `Duplicate value for ${field}. Please use a different value.`);
};
const handleValidationErrorDB = (err) => {
  const messages = Object.values(err.errors || {}).map((el) => el.message);
  return new ApiError(400, messages.join('. ') || 'Invalid input data');
};
const handleJWTError = () => new ApiError(401, 'Invalid token. Please log in again.');
const handleJWTExpiredError = () => new ApiError(401, 'Your session has expired. Please log in again.');
const handleMulterError = (err) => new ApiError(400, err.message || 'File upload failed');

const globalErrorHandler = (err, req, res, next) => {
  let error = err;
  error.statusCode = error.statusCode || 500;
  error.status = error.status || 'error';

  if (process.env.NODE_ENV === 'development') {
    console.error('ERROR 💥', error);
    return res.status(error.statusCode).json({
      success: false,
      error,
      message: error.message,
      stack: error.stack
    });
  }

  // Convert known operational Mongoose / JWT / Multer errors cleanly in production
  if (error.name === 'CastError') error = handleCastErrorDB(error);
  else if (error.code === 11000) error = handleDuplicateFieldsDB(error);
  else if (error.name === 'ValidationError') error = handleValidationErrorDB(error);
  else if (error.name === 'JsonWebTokenError') error = handleJWTError();
  else if (error.name === 'TokenExpiredError') error = handleJWTExpiredError();
  else if (error.name === 'MulterError') error = handleMulterError(error);

  if (error.isOperational) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message
    });
  }

  // Unknown programming error: log internally, never leak internals to clients
  console.error('UNHANDLED ERROR 💥', error.name, error.message);
  return res.status(500).json({
    success: false,
    message: 'Something went wrong!'
  });
};

module.exports = globalErrorHandler;
