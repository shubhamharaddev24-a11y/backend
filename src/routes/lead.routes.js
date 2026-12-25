const express = require('express');
const leadController = require('../controllers/lead.controller');
const { validateLead } = require('../validators/lead.validator');
const { protect, restrictTo } = require('../middlewares/auth.middleware');
const { contactLimiter } = require('../middlewares/rateLimit.middleware');

const router = express.Router();

// Public routes (rate-limited + validated)
router.post('/', contactLimiter, validateLead, leadController.createLead);
router.get('/public/testimonials', leadController.getPublicTestimonials);

// Protected routes (admin) — static paths MUST come before /:id
router.get('/stats/summary', protect, restrictTo('admin'), leadController.getLeadStats);
router.get('/', protect, restrictTo('admin'), leadController.getAllLeads);
router.get('/:id', protect, restrictTo('admin'), leadController.getLeadById);
router.patch('/:id/status', protect, restrictTo('admin'), leadController.updateLeadStatus);
router.put('/:id', protect, restrictTo('admin'), leadController.updateLead);
router.delete('/:id', protect, restrictTo('admin'), leadController.deleteLead);

module.exports = router;
