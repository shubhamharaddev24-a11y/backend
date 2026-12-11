const { body, validationResult } = require('express-validator');

const validateLead = async (req, res, next) => {
  try {
    await Promise.all([
      body('name')
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage('Name must be between 2 and 100 characters')
        .run(req),
      body('email')
        .optional({ values: 'falsy' })
        .isEmail()
        .normalizeEmail()
        .withMessage('Please provide a valid email address')
        .run(req),
      body('phone')
        .trim()
        .isLength({ min: 10, max: 20 })
        .withMessage('Please provide a valid phone number')
        .matches(/^[+]?[\d\s\-\(\)]+$/)
        .withMessage('Phone number can only contain digits, spaces, and basic symbols')
        .run(req),
      body('subject')
        .optional({ values: 'falsy' })
        .trim()
        .isLength({ max: 150 })
        .withMessage('Subject cannot exceed 150 characters')
        .run(req),
      body('service')
        .optional({ values: 'falsy' })
        .trim()
        .isLength({ max: 150 })
        .withMessage('Service cannot exceed 150 characters')
        .run(req),
      body('message')
        .optional({ values: 'falsy' })
        .trim()
        .isLength({ max: 2000 })
        .withMessage('Message cannot exceed 2000 characters')
        .run(req)
    ]);

    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      const errorList = errors.array();
      return res.status(400).json({
        success: false,
        message: errorList.map(e => e.msg).join('. ') || 'Validation failed',
        errors: errorList
      });
    }

    next();
  } catch (err) {
    next(err);
  }
};

module.exports = { validateLead };

