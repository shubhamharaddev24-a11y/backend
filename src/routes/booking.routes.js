const express = require('express');
const bookingController = require('../controllers/booking.controller');
const razorpayController = require('../controllers/razorpay.controller');
const { validateBooking } = require('../validators/booking.validator');
const { protect, restrictTo, optionalAuth } = require('../middlewares/auth.middleware');
const { contactLimiter, paymentLimiter } = require('../middlewares/rateLimit.middleware');

const router = express.Router();

// Public routes (rate-limited + validated)
router.post('/', contactLimiter, optionalAuth, validateBooking, bookingController.createBooking);
router.get('/public/services', bookingController.getPublicServices);

// Marketplace Gig & Quotation Routes
router.get('/marketplace/available', bookingController.getAvailableOrders);
router.get('/marketplace/stats', protect, restrictTo('admin'), bookingController.getMarketplaceStats);
router.post('/marketplace/order', contactLimiter, optionalAuth, validateBooking, bookingController.createBooking);
router.post('/marketplace/:id/claim', protect, restrictTo('freelancer', 'photographer', 'admin', 'user'), bookingController.claimOrder);
router.post('/marketplace/:id/quote', protect, restrictTo('freelancer', 'photographer', 'admin', 'user'), bookingController.submitQuotation);
router.patch('/marketplace/:id/accept-quote/:quoteId', protect, bookingController.acceptQuotation);
router.get('/marketplace/my-client-orders', protect, bookingController.getMyClientOrders);
router.get('/marketplace/my-claimed-orders', protect, bookingController.getMyFreelancerOrders);
router.patch('/marketplace/:id/complete', protect, bookingController.completeOrder);
router.patch('/marketplace/:id/cancel', protect, bookingController.cancelOrder);

// Razorpay Webhook (MUST stay above /:id; authenticated via x-razorpay-signature HMAC-SHA256)
router.post('/razorpay/webhook', razorpayController.handleRazorpayWebhook);

// Payment & Payout Routes (Razorpay Checkout + Manual UPI + Admin Verification & Creator Settlement)
router.post('/:id/razorpay/order', paymentLimiter, protect, razorpayController.createRazorpayOrder);
router.post('/:id/razorpay/verify', paymentLimiter, protect, razorpayController.verifyRazorpayPayment);
router.post('/:id/payments', paymentLimiter, protect, bookingController.submitOrderPayment);
router.patch('/:id/payments/:paymentId/verify', protect, restrictTo('admin'), bookingController.verifyOrderPayment);
router.patch('/:id/settle-payout', protect, restrictTo('admin'), bookingController.settleCreatorPayout);

// Protected routes (admin) — static paths MUST come before /:id
router.get('/stats/summary', protect, restrictTo('admin'), bookingController.getBookingStats);
router.patch('/:id/fulfill-in-house', protect, restrictTo('admin'), bookingController.fulfillInHouse);
router.patch('/:id/launch', protect, restrictTo('admin'), bookingController.launchOrderToMarketplace);
router.post('/marketplace/:id/launch', protect, restrictTo('admin'), bookingController.launchOrderToMarketplace);
router.get('/', protect, restrictTo('admin'), bookingController.getAllBookings);
router.get('/:id', protect, restrictTo('admin'), bookingController.getBookingById);
router.patch('/:id/status', protect, restrictTo('admin'), bookingController.updateBookingStatus);
router.put('/:id', protect, restrictTo('admin'), bookingController.updateBooking);
router.delete('/:id', protect, restrictTo('admin'), bookingController.deleteBooking);

module.exports = router;
