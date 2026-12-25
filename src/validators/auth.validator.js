const { body, validationResult } = require('express-validator');

const validateAuth = async (req, res, next) => {
  try {
    // Login validation (keep min 6 for legacy accounts)
    if (req.path === '/login') {
      await Promise.all([
        body('email')
          .isEmail()
          .normalizeEmail()
          .withMessage('Please provide a valid email address')
          .run(req),
        body('password')
          .isString()
          .isLength({ min: 6, max: 128 })
          .withMessage('Password must be at least 6 characters long')
          .run(req)
      ]);
    }

    // Register validation (require stronger minimum 8-char password for new accounts)
    if (req.path === '/register') {
      await Promise.all([
        body('name')
          .trim()
          .isLength({ min: 2, max: 50 })
          .withMessage('Name must be between 2 and 50 characters')
          .run(req),
        body('email')
          .isEmail()
          .normalizeEmail()
          .withMessage('Please provide a valid email address')
          .run(req),
        body('password')
          .isString()
          .isLength({ min: 8, max: 128 })
          .withMessage('Password must be between 8 and 128 characters long')
          .run(req),
        body('phone')
          .optional({ values: 'falsy' })
          .trim()
          .isLength({ min: 10, max: 20 })
          .matches(/^[+]?[\d\s\-()]+$/)
          .withMessage('Please provide a valid phone number')
          .run(req)
      ]);
    }

    // Update password validation
    if (req.path === '/update-password') {
      await Promise.all([
        body('currentPassword')
          .isString()
          .notEmpty()
          .withMessage('Current password is required')
          .run(req),
        body('newPassword')
          .isString()
          .isLength({ min: 8, max: 128 })
          .withMessage('New password must be between 8 and 128 characters long')
          .run(req)
      ]);
    }

    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      const errorList = errors.array();
      return res.status(400).json({
        success: false,
        message: errorList.map((e) => e.msg).join('. ') || 'Validation failed',
        errors: errorList
      });
    }

    next();
  } catch (err) {
    next(err);
  }
};

module.exports = { validateAuth };
