const express = require('express');
const authController = require('../controllers/auth.controller');
const { validateAuth } = require('../validators/auth.validator');
const { protect, restrictTo } = require('../middlewares/auth.middleware');
const { authLimiter } = require('../middlewares/rateLimit.middleware');

const router = express.Router();

// Public routes (protected by brute-force rate limiting)
router.post('/login', authLimiter, validateAuth, authController.login);
router.post('/register', authLimiter, validateAuth, authController.register);

// Protected routes
router.get('/me', protect, authController.getMe);
router.put('/update-password', authLimiter, protect, validateAuth, authController.updatePassword);
router.put('/payout-details', protect, authController.updatePayoutDetails);
router.post('/logout', protect, authController.logout);

// Admin routes
router.get('/admin/users', protect, restrictTo('admin'), authController.getAllUsers);
router.delete('/admin/users/:id', protect, restrictTo('admin'), authController.deleteUser);

module.exports = router;
