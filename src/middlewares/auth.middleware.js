const User = require('../models/User.model');
const jwt = require('jsonwebtoken');
const { promisify } = require('util');

const extractBearerToken = (req) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const parts = authHeader.split(' ');
  return parts.length === 2 && parts[1] ? parts[1].trim() : null;
};

const protect = async (req, res, next) => {
  try {
    const token = extractBearerToken(req);

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'You are not logged in! Please log in to get access.'
      });
    }

    // Verify token strictly with HS256 to block algorithm-confusion attacks
    const decoded = await promisify(jwt.verify)(token, process.env.JWT_SECRET, {
      algorithms: ['HS256']
    });

    if (!decoded || !decoded.id) {
      return res.status(401).json({
        success: false,
        message: 'Invalid token. Please log in again.'
      });
    }

    const currentUser = await User.findById(decoded.id);
    if (!currentUser) {
      return res.status(401).json({
        success: false,
        message: 'The user belonging to this token no longer exists.'
      });
    }

    if (!currentUser.isActive) {
      return res.status(401).json({
        success: false,
        message: 'Your account has been deactivated. Please contact support.'
      });
    }

    // Invalidate tokens issued prior to the latest password change
    if (
      currentUser.passwordChangedAt &&
      typeof decoded.iat === 'number' &&
      decoded.iat < Math.floor(currentUser.passwordChangedAt.getTime() / 1000)
    ) {
      return res.status(401).json({
        success: false,
        message: 'Password was recently changed. Please log in again.'
      });
    }

    req.user = currentUser;
    next();
  } catch (error) {
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired token. Please log in again.'
    });
  }
};

const restrictTo = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: 'You do not have permission to perform this action'
      });
    }
    next();
  };
};

const optionalAuth = async (req, res, next) => {
  try {
    const token = extractBearerToken(req);
    if (token) {
      const decoded = await promisify(jwt.verify)(token, process.env.JWT_SECRET, {
        algorithms: ['HS256']
      });
      if (decoded && decoded.id) {
        const currentUser = await User.findById(decoded.id);
        const passwordValid =
          !currentUser?.passwordChangedAt ||
          (typeof decoded.iat === 'number' &&
            decoded.iat >= Math.floor(currentUser.passwordChangedAt.getTime() / 1000));
        if (currentUser && currentUser.isActive && passwordValid) {
          req.user = currentUser;
        }
      }
    }
    next();
  } catch (error) {
    next();
  }
};

module.exports = { protect, restrictTo, optionalAuth };
