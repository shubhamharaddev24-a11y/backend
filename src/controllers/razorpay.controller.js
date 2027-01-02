const crypto = require('crypto');
const mongoose = require('mongoose');
const Booking = require('../models/Booking.model');
const ApiResponse = require('../utils/ApiResponse');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const env = require('../config/env');

const safeEqualHex = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

const isBookingOwnerOrAdmin = (booking, user) => {
  if (!user) return false;
  if (user.role === 'admin') return true;
  const clientMatch = booking.client && booking.client.toString() === user._id.toString();
  const emailMatch =
    booking.customerEmail &&
    user.email &&
    booking.customerEmail.toLowerCase() === user.email.toLowerCase();
  return Boolean(clientMatch || emailMatch);
};

const getBookingTotal = (booking) =>
  Math.max(0, Number(booking.sellingPrice || booking.totalPrice || booking.budget || 0));

// Shared idempotent crediting helper used by both /verify and /webhook
const creditVerifiedRazorpayPayment = async ({
  booking,
  razorpayOrderId,
  razorpayPaymentId,
  amountPaise,
  sourceLabel,
  actorUserId
}) => {
  booking.payments = booking.payments || [];

  let entry = booking.payments.find(
    (p) => p.method === 'razorpay' && p.razorpayOrderId === razorpayOrderId
  );

  // If already verified (e.g., webhook/verify race or retry), return idempotently with zero double-credit
  if (entry && entry.status === 'verified') {
    return { alreadyVerified: true, booking };
  }

  const paidInr = amountPaise ? Math.round(Number(amountPaise)) / 100 : null;

  if (!entry) {
    // Reject unexpected order IDs that were never created for this booking
    throw new ApiError(400, 'Razorpay order does not belong to this booking.');
  }

  // Cross-check amount if supplied by Razorpay webhook payload (tolerance: ₹1 rounding)
  if (paidInr !== null && Math.abs(paidInr - Number(entry.amount)) > 1) {
    throw new ApiError(400, 'Paid amount mismatch detected.');
  }

  entry.status = 'verified';
  entry.referenceId = razorpayPaymentId || entry.referenceId;
  entry.verifiedAt = new Date();
  if (actorUserId) entry.verifiedBy = actorUserId;
  entry.notes = entry.notes
    ? `${entry.notes} | Verified via ${sourceLabel}`
    : `Verified via ${sourceLabel}`;

  // Recompute authoritative totals strictly from verified entries
  const totalVerified = booking.payments
    .filter((p) => p.status === 'verified')
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const totalOrderPrice = getBookingTotal(booking);
  booking.advancePaid = totalVerified;
  booking.balanceDue = Math.max(0, totalOrderPrice - totalVerified);
  booking.paymentStatus = booking.balanceDue <= 0 ? 'fully_paid' : 'advance_paid';

  if (
    booking.paymentStatus === 'fully_paid' &&
    booking.status === 'completed' &&
    booking.fulfillmentType !== 'in_house' &&
    booking.creatorPayoutStatus === 'pending' &&
    (booking.creatorCost || booking.freelancerPayout || 0) > 0
  ) {
    booking.creatorPayoutStatus = 'eligible';
  }

  booking.notes = booking.notes || [];
  booking.notes.push({
    content: `Razorpay payment of ₹${Number(entry.amount).toLocaleString('en-IN')} (${entry.type}) confirmed via ${sourceLabel}. Payment ID: ${razorpayPaymentId}. Balance due: ₹${booking.balanceDue.toLocaleString('en-IN')}.`,
    addedBy: actorUserId || booking.client || undefined,
    createdAt: new Date()
  });

  await booking.save();
  return { alreadyVerified: false, booking };
};

// 1. Create a Razorpay order (authoritative server-side amount check)
exports.createRazorpayOrder = asyncHandler(async (req, res, next) => {
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
    return next(new ApiError(503, 'Online payment gateway is not configured yet. Please use Manual UPI.'));
  }

  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return next(new ApiError(400, 'Invalid booking ID'));
  }

  const booking = await Booking.findById(id);
  if (!booking) {
    return next(new ApiError(404, 'Booking order not found'));
  }

  if (!isBookingOwnerOrAdmin(booking, req.user)) {
    return next(new ApiError(403, 'Not authorized to pay for this order'));
  }

  if (['cancelled', 'expired'].includes(booking.status)) {
    return next(new ApiError(400, `Cannot accept payment for a ${booking.status} order.`));
  }

  const totalOrderPrice = getBookingTotal(booking);
  const currentPaid = Number(booking.advancePaid || 0);
  const remaining = Math.max(0, totalOrderPrice - currentPaid);

  if (remaining <= 0) {
    return next(new ApiError(400, 'This order is already fully paid.'));
  }

  const requestedAmount = Number(req.body.amount);
  const payAmount = Number.isFinite(requestedAmount) && requestedAmount > 0
    ? Math.round(requestedAmount)
    : remaining;

  if (payAmount < 1) {
    return next(new ApiError(400, 'Payment amount must be at least ₹1.'));
  }
  if (payAmount > remaining) {
    return next(new ApiError(400, `Payment amount exceeds remaining balance of ₹${remaining.toLocaleString('en-IN')}.`));
  }

  const paymentType = ['advance', 'balance', 'full'].includes(req.body.type)
    ? req.body.type
    : payAmount >= remaining
      ? (currentPaid > 0 ? 'balance' : 'full')
      : 'advance';

  const amountPaise = payAmount * 100;
  const receipt = `cg_${id.slice(-8)}_${Date.now().toString(36)}`.slice(0, 40);
  const authToken = Buffer.from(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`).toString('base64');

  const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${authToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      amount: amountPaise,
      currency: 'INR',
      receipt,
      payment_capture: 1,
      notes: {
        bookingId: id,
        paymentType,
        userId: req.user._id.toString()
      }
    }),
    signal: AbortSignal.timeout(15000)
  });

  if (!rzpRes.ok) {
    const errText = await rzpRes.text().catch(() => '');
    console.error('Razorpay order creation failed:', rzpRes.status, errText.slice(0, 300));
    return next(new ApiError(502, 'Could not initiate payment with Razorpay. Please try again or use Manual UPI.'));
  }

  const rzpOrder = await rzpRes.json();

  // Record pending intent tied to this exact Razorpay Order ID
  booking.payments = booking.payments || [];
  booking.payments.push({
    type: paymentType,
    amount: payAmount,
    method: 'razorpay',
    razorpayOrderId: rzpOrder.id,
    referenceId: rzpOrder.id,
    status: 'pending_verification',
    notes: 'Razorpay Checkout initiated'
  });

  await booking.save();

  res.status(200).json(
    ApiResponse.success({
      keyId: env.RAZORPAY_KEY_ID,
      orderId: rzpOrder.id,
      amount: rzpOrder.amount,
      currency: rzpOrder.currency || 'INR',
      bookingId: booking._id,
      paymentType,
      description: booking.title || booking.eventType || 'CoreGig Service Booking',
      prefill: {
        name: booking.customerName || req.user.name || '',
        email: booking.customerEmail || req.user.email || '',
        contact: booking.customerPhone || req.user.phone || ''
      }
    }, 'Razorpay order created successfully')
  );
});

// 2. Verify Razorpay Checkout signature (HMAC-SHA256 + timingSafeEqual)
exports.verifyRazorpayPayment = asyncHandler(async (req, res, next) => {
  if (!env.RAZORPAY_KEY_SECRET) {
    return next(new ApiError(503, 'Payment verification secret is not configured.'));
  }

  const { id } = req.params;
  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};

  if (!mongoose.Types.ObjectId.isValid(id)) {
    return next(new ApiError(400, 'Invalid booking ID'));
  }
  if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    return next(new ApiError(400, 'Missing Razorpay verification fields.'));
  }

  const booking = await Booking.findById(id);
  if (!booking) {
    return next(new ApiError(404, 'Booking order not found'));
  }
  if (!isBookingOwnerOrAdmin(booking, req.user)) {
    return next(new ApiError(403, 'Not authorized to verify payment for this order'));
  }

  const expectedSignature = crypto
    .createHmac('sha256', env.RAZORPAY_KEY_SECRET)
    .update(`${razorpay_order_id}|${razorpay_payment_id}`)
    .digest('hex');

  if (!safeEqualHex(expectedSignature, String(razorpay_signature))) {
    return next(new ApiError(400, 'Invalid payment signature. Verification failed.'));
  }

  const result = await creditVerifiedRazorpayPayment({
    booking,
    razorpayOrderId: String(razorpay_order_id),
    razorpayPaymentId: String(razorpay_payment_id),
    amountPaise: null,
    sourceLabel: 'Razorpay Checkout',
    actorUserId: req.user._id
  });

  res.status(200).json(
    ApiResponse.success(
      result.booking,
      result.alreadyVerified
        ? 'Payment was already verified!'
        : 'Payment verified and credited to your booking!'
    )
  );
});

// 3. Razorpay Server-to-Server Webhook (raw body HMAC-SHA256 verification)
exports.handleRazorpayWebhook = asyncHandler(async (req, res, next) => {
  if (!env.RAZORPAY_WEBHOOK_SECRET) {
    return res.status(503).json({ success: false, message: 'Webhook secret not configured' });
  }

  const signature = req.headers['x-razorpay-signature'];
  if (!signature || !req.rawBody || !Buffer.isBuffer(req.rawBody)) {
    return res.status(400).json({ success: false, message: 'Missing webhook signature or raw body' });
  }

  const expectedSignature = crypto
    .createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET)
    .update(req.rawBody)
    .digest('hex');

  if (!safeEqualHex(expectedSignature, String(signature))) {
    return res.status(401).json({ success: false, message: 'Invalid webhook signature' });
  }

  const event = req.body?.event;
  const paymentEntity = req.body?.payload?.payment?.entity;
  const orderEntity = req.body?.payload?.order?.entity;
  const razorpayOrderId = paymentEntity?.order_id || orderEntity?.id;
  const razorpayPaymentId = paymentEntity?.id || '';
  const amountPaise = paymentEntity?.amount || orderEntity?.amount_paid || null;

  if (!razorpayOrderId) {
    return res.status(200).json({ status: 'ignored', reason: 'no_order_id' });
  }

  const booking = await Booking.findOne({
    'payments.razorpayOrderId': razorpayOrderId
  });

  if (!booking) {
    return res.status(200).json({ status: 'ignored', reason: 'booking_not_found' });
  }

  if (event === 'payment.captured' || event === 'order.paid') {
    await creditVerifiedRazorpayPayment({
      booking,
      razorpayOrderId,
      razorpayPaymentId,
      amountPaise,
      sourceLabel: `Razorpay Webhook (${event})`,
      actorUserId: null
    });
  } else if (event === 'payment.failed') {
    const entry = booking.payments.find(
      (p) => p.method === 'razorpay' && p.razorpayOrderId === razorpayOrderId
    );
    if (entry && entry.status === 'pending_verification') {
      entry.status = 'rejected';
      entry.referenceId = razorpayPaymentId || entry.referenceId;
      entry.notes = `Razorpay payment failed${paymentEntity?.error_description ? `: ${paymentEntity.error_description}` : ''}`;
      booking.notes = booking.notes || [];
      booking.notes.push({
        content: `Razorpay payment attempt failed (${razorpayPaymentId || razorpayOrderId}).`,
        createdAt: new Date()
      });
      await booking.save();
    }
  }

  return res.status(200).json({ status: 'ok' });
});
