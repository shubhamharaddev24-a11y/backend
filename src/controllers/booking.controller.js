const Booking = require('../models/Booking.model');
const Service = require('../models/Service.model');
const User = require('../models/User.model');
const ApiResponse = require('../utils/ApiResponse');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');
const emailService = require('../services/email.service');

// Helper to determine category from eventType
const getCategoryForType = (eventType) => {
  if (!eventType) return 'photography';
  const lower = eventType.toLowerCase();
  if (lower.includes('drone') || lower.includes('video') || lower.includes('reel') || lower.includes('cinemat') || lower.includes('film') || lower.includes('teaser')) return 'videography';
  if (lower.includes('web') || lower.includes('seo') || lower.includes('digital') || lower.includes('app') || lower.includes('software')) return 'digital';
  if (lower.includes('design') || lower.includes('logo') || lower.includes('brand') || lower.includes('print') || lower.includes('album') || lower.includes('invitation')) return 'design';
  return 'photography';
};

const calculateAuthoritativeServicePrice = (service, duration, submittedBudget) => {
  const basePrice = Number(service.price || 0);
  if (duration === 'Custom') {
    const budgetVal = Number(submittedBudget) || basePrice;
    const minFloor = Number(service.minPrice || 0);
    return Math.max(minFloor, budgetVal);
  }
  const cat = (service.category || 'photography').toLowerCase();
  const isShoot = cat === 'photography' || cat === 'videography';
  if (!isShoot || !duration) return basePrice;

  const mult = (d) => (d === '2 Days' ? 1.6 : d === '3 Days' ? 2.2 : 1);
  return Math.max(basePrice, Math.round(basePrice * (mult(duration) / mult(service.duration))));
};

const getEntityId = (val) => (val && val._id ? val._id.toString() : val ? val.toString() : '');

const isAdvancePaid = (order) =>
  Number(order?.advancePaid || 0) > 0 ||
  ['advance_paid', 'fully_paid'].includes(order?.paymentStatus);

// Anti-disintermediation: hide client contact details from creators until advance payment is verified
const maskOrderForCreator = (order, viewerId) => {
  const obj = typeof order.toObject === 'function' ? order.toObject() : { ...order };
  const winnerId = getEntityId(obj.claimedBy);
  const isWinner = Boolean(winnerId && winnerId === viewerId);
  const unlocked = Boolean(isWinner && isAdvancePaid(obj));

  delete obj.internalNotes;
  if (!unlocked) {
    delete obj.customerPhone;
    delete obj.customerEmail;
    delete obj.notes;
    delete obj.payments;
    if (obj.client && typeof obj.client === 'object') {
      obj.client = { ...obj.client };
      delete obj.client.email;
      delete obj.client.phone;
    }
    obj.contactMasked = true;
    obj.contactUnlocked = false;
  } else {
    obj.contactMasked = false;
    obj.contactUnlocked = true;
  }

  // Creators should only ever see their own quotation, never competitors' prices or contacts
  obj.quotations = (obj.quotations || []).filter(
    (q) => getEntityId(q.provider) === viewerId
  );

  return obj;
};

// Anti-disintermediation: hide assigned creator contact details from clients until advance payment is verified
// Competing / unaccepted quoters' phone & email stay masked permanently.
const maskOrderForClient = (order) => {
  const obj = typeof order.toObject === 'function' ? order.toObject() : { ...order };
  const unlocked = Boolean(obj.claimedBy && isAdvancePaid(obj));

  delete obj.internalNotes;
  delete obj.notes;

  obj.quotations = (obj.quotations || []).map((q) => {
    const qObj = typeof q.toObject === 'function' ? q.toObject() : { ...q };
    const allowQuoteContact = qObj.status === 'accepted' && unlocked;
    if (!allowQuoteContact) {
      delete qObj.providerEmail;
      delete qObj.providerPhone;
      if (qObj.provider && typeof qObj.provider === 'object') {
        qObj.provider = { ...qObj.provider };
        delete qObj.provider.email;
        delete qObj.provider.phone;
      }
    }
    return qObj;
  });

  if (!unlocked) {
    if (obj.claimedBy && typeof obj.claimedBy === 'object') {
      obj.claimedBy = { ...obj.claimedBy };
      delete obj.claimedBy.email;
      delete obj.claimedBy.phone;
    }
    obj.contactMasked = true;
    obj.contactUnlocked = false;
  } else {
    obj.contactMasked = false;
    obj.contactUnlocked = true;
  }

  return obj;
};

const pickAllowed = (source, allowedKeys) => {
  const result = {};
  for (const key of allowedKeys) {
    if (source && Object.prototype.hasOwnProperty.call(source, key) && source[key] !== undefined) {
      result[key] = source[key];
    }
  }
  return result;
};

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const BOOKING_CREATE_PUBLIC_FIELDS = [
  'customerName',
  'customerEmail',
  'customerPhone',
  'service',
  'title',
  'category',
  'eventType',
  'eventDate',
  'eventLocation',
  'eventDuration',
  'guestCount',
  'budget',
  'message'
];

const BOOKING_ADMIN_EXTRA_FIELDS = [
  'status',
  'commissionRate',
  'expiryHours',
  'advancePercent',
  'internalNotes',
  'assignedTo',
  'fulfillmentType',
  'expenses',
  'targetCreatorPayout'
];

const BOOKING_ADMIN_UPDATE_FIELDS = [
  'customerName',
  'customerEmail',
  'customerPhone',
  'service',
  'title',
  'category',
  'eventType',
  'eventDate',
  'eventLocation',
  'eventDuration',
  'guestCount',
  'budget',
  'totalPrice',
  'sellingPrice',
  'message',
  'status',
  'assignedTo',
  'commissionRate',
  'expenses',
  'advancePercent',
  'internalNotes',
  'fulfillmentType'
];

const BOOKING_ALLOWED_SORT = new Set(['createdAt', 'eventDate', 'totalPrice', 'status', 'updatedAt', 'expiresAt']);

// Create booking / Post Marketplace Order
exports.createBooking = asyncHandler(async (req, res, next) => {
  const isAdmin = Boolean(req.user && req.user.role === 'admin');
  const bookingData = pickAllowed(
    req.body,
    isAdmin ? [...BOOKING_CREATE_PUBLIC_FIELDS, ...BOOKING_ADMIN_EXTRA_FIELDS] : BOOKING_CREATE_PUBLIC_FIELDS
  );

  // Sanitize budget numeric bounds
  if (bookingData.budget !== undefined) {
    const numBudget = Number(bookingData.budget);
    bookingData.budget = Number.isFinite(numBudget) && numBudget >= 0 ? Math.min(numBudget, 50000000) : 0;
  }

  // Get service details if service is specified and compute authoritative server-side price
  if (bookingData.service) {
    const service = await Service.findById(bookingData.service);
    if (service) {
      bookingData.totalPrice = calculateAuthoritativeServicePrice(
        service,
        bookingData.eventDuration || service.duration,
        bookingData.budget
      );
      bookingData.budget = bookingData.totalPrice;
    }
  }

  // Set totalPrice from validated budget if not set by a service record
  if (!bookingData.totalPrice && bookingData.budget) {
    bookingData.totalPrice = Number(bookingData.budget);
  }

  // Auto-set category based on eventType if not provided
  if (!bookingData.category && bookingData.eventType) {
    bookingData.category = getCategoryForType(bookingData.eventType);
  }

  // Set client if authenticated
  if (req.user) {
    bookingData.client = req.user._id;
    if (!bookingData.customerName) bookingData.customerName = req.user.name;
    if (!bookingData.customerEmail) bookingData.customerEmail = req.user.email;
    if (!bookingData.customerPhone && req.user.phone) bookingData.customerPhone = req.user.phone;
  }

  // Set title fallback
  if (!bookingData.title) {
    const typeLabel = bookingData.eventType ? bookingData.eventType.replace('-', ' ').toUpperCase() : 'CREATIVE SERVICE';
    bookingData.title = `${typeLabel} in ${bookingData.eventLocation || 'Thane / Mumbai'}`.slice(0, 150);
  }

  // Enforce flat 10% platform fee / 90% creator payout split (server-controlled)
  const price = Math.max(0, Number(bookingData.totalPrice || bookingData.budget || 0));
  const rate = 10;
  bookingData.commissionRate = rate;
  bookingData.platformFee = Math.round((price * rate) / 100);
  bookingData.freelancerPayout = Math.max(0, price - bookingData.platformFee);
  bookingData.targetCreatorPayout = bookingData.freelancerPayout;

  // Force clean initial payment & payout ledger (prevents client-side tampering)
  bookingData.advancePaid = 0;
  bookingData.balanceDue = price;
  bookingData.paymentStatus = 'unpaid';
  bookingData.payments = [];
  bookingData.creatorPayoutStatus = 'pending';

  // Set expiry timestamp and review status
  const rawHours = isAdmin && bookingData.expiryHours ? Number(bookingData.expiryHours) : 24;
  const hours = Number.isFinite(rawHours) ? Math.min(720, Math.max(1, rawHours)) : 24;
  bookingData.expiryHours = hours;

  if (isAdmin) {
    bookingData.status = bookingData.status || 'open';
    bookingData.isLaunched = true;
    bookingData.adminApproved = true;
    bookingData.launchedAt = new Date();
    bookingData.launchedBy = req.user._id;
    bookingData.expiresAt = new Date(Date.now() + hours * 60 * 60 * 1000);
  } else {
    // Orders from clients/customers go to Admin Workspace FIRST before launching to creators
    bookingData.status = 'pending';
    bookingData.isLaunched = false;
    bookingData.adminApproved = false;
    bookingData.expiresAt = null;
  }

  // Create new booking
  const newBooking = await Booking.create(bookingData);

  // Populate if service exists
  if (newBooking.service) {
    await newBooking.populate('service', 'name price category');
  }

  // Send email notification
  try {
    await emailService.sendBookingConfirmation(newBooking);
  } catch (error) {
    console.error('Failed to send booking confirmation email:', error);
  }

  res.status(201).json(
    ApiResponse.created(newBooking, 'Order posted to marketplace successfully')
  );
});

// Get all bookings (Admin)
exports.getAllBookings = asyncHandler(async (req, res, next) => {
  const { status, category, sortBy = 'createdAt' } = req.query;
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
  const safeSortBy = BOOKING_ALLOWED_SORT.has(String(sortBy)) ? String(sortBy) : 'createdAt';

  const filter = {};
  if (typeof status === 'string' && status) filter.status = status;
  if (typeof category === 'string' && category) filter.category = category;

  const skip = (page - 1) * limit;

  const bookings = await Booking.find(filter)
    .sort({ [safeSortBy]: -1 })
    .skip(skip)
    .limit(limit)
    .populate('service', 'name price category')
    .populate('client', 'name email phone')
    .populate('claimedBy', 'name email phone payoutDetails')
    .populate('assignedTo', 'name email');

  const total = await Booking.countDocuments(filter);

  res.status(200).json(
    ApiResponse.success({
      bookings,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit)
      }
    }, 'Bookings retrieved successfully')
  );
});

// Get booking by ID
exports.getBookingById = asyncHandler(async (req, res, next) => {
  const booking = await Booking.findById(req.params.id)
    .populate('service', 'name price category features')
    .populate('client', 'name email phone')
    .populate('claimedBy', 'name email phone avatar skills city')
    .populate('quotations.provider', 'name email phone avatar skills city');

  if (!booking) {
    return next(new ApiError(404, 'Booking not found'));
  }

  res.status(200).json(
    ApiResponse.success(booking, 'Booking retrieved successfully')
  );
});

// Update booking status
exports.updateBookingStatus = asyncHandler(async (req, res, next) => {
  const { status, notes } = req.body;

  const booking = await Booking.findByIdAndUpdate(
    req.params.id,
    { 
      status,
      $push: {
        notes: {
          content: notes || `Status changed to ${status}`,
          addedBy: req.user.id,
          createdAt: new Date()
        }
      }
    },
    { new: true, runValidators: true }
  ).populate('service', 'name price category')
   .populate('assignedTo', 'name email');

  if (!booking) {
    return next(new ApiError(404, 'Booking not found'));
  }

  // Send email notification for status change
  try {
    await emailService.sendBookingStatusUpdate(booking);
  } catch (error) {
    console.error('Failed to send booking status email:', error);
  }

  res.status(200).json(
    ApiResponse.success(booking, 'Booking status updated successfully')
  );
});

// Update booking
exports.updateBooking = asyncHandler(async (req, res, next) => {
  const safeUpdate = pickAllowed(req.body, BOOKING_ADMIN_UPDATE_FIELDS);
  const booking = await Booking.findById(req.params.id);

  if (!booking) {
    return next(new ApiError(404, 'Booking not found'));
  }

  Object.assign(booking, safeUpdate);
  if (safeUpdate.totalPrice !== undefined || safeUpdate.sellingPrice !== undefined || safeUpdate.budget !== undefined) {
    const updatedPrice = Math.max(0, Number(safeUpdate.sellingPrice ?? safeUpdate.totalPrice ?? safeUpdate.budget ?? 0));
    booking.sellingPrice = updatedPrice;
    booking.totalPrice = updatedPrice;
    booking.budget = updatedPrice;
  }
  if (booking.fulfillmentType !== 'in_house') {
    const price = booking.sellingPrice || booking.totalPrice || booking.budget || 0;
    booking.commissionRate = 10;
    booking.platformFee = Math.round((price * 10) / 100);
    booking.freelancerPayout = Math.max(0, price - booking.platformFee);
    booking.targetCreatorPayout = booking.freelancerPayout;
    booking.netMargin = Math.max(0, booking.platformFee - (booking.expenses || 0));
  }
  await booking.save();
  await booking.populate('service', 'name price category');
  await booking.populate('assignedTo', 'name email');

  res.status(200).json(
    ApiResponse.success(booking, 'Booking updated successfully')
  );
});

// Delete booking
exports.deleteBooking = asyncHandler(async (req, res, next) => {
  const booking = await Booking.findByIdAndDelete(req.params.id);

  if (!booking) {
    return next(new ApiError(404, 'Booking not found'));
  }

  res.status(200).json(
    ApiResponse.success(null, 'Booking deleted successfully')
  );
});

// Get booking statistics
exports.getBookingStats = asyncHandler(async (req, res, next) => {
  const stats = await Booking.aggregate([
    {
      $group: {
        _id: '$status',
        count: { $sum: 1 },
        totalRevenue: { $sum: '$totalPrice' }
      }
    }
  ]);

  const totalBookings = await Booking.countDocuments();
  const totalRevenue = await Booking.aggregate([
    { $match: { status: 'completed' } },
    { $group: { _id: null, total: { $sum: '$totalPrice' } } }
  ]);

  const upcomingBookings = await Booking.countDocuments({
    status: 'confirmed',
    eventDate: { $gte: new Date() }
  });

  res.status(200).json(
    ApiResponse.success({
      totalBookings,
      totalRevenue: totalRevenue[0]?.total || 0,
      upcomingBookings,
      statusBreakdown: stats
    }, 'Booking statistics retrieved successfully')
  );
});

// Get public services
exports.getPublicServices = asyncHandler(async (req, res, next) => {
  const { category } = req.query;

  const filter = { isActive: true };
  if (category) {
    filter.category = category;
  }

  const services = await Service.find(filter)
    .sort({ sortOrder: 1, name: 1 })
    .select('name description category price duration features images');

  res.status(200).json(
    ApiResponse.success(services, 'Services retrieved successfully')
  );
});

// ==========================================
// MARKETPLACE GIG & EARNINGS CONTROLLERS
// ==========================================

// 1. Get all available marketplace orders with countdown/expiry info
exports.getAvailableOrders = asyncHandler(async (req, res, next) => {
  const now = new Date();

  // Auto-expire orders that passed their expiration time
  await Booking.updateMany(
    { status: 'open', isLaunched: true, expiresAt: { $lte: now } },
    { $set: { status: 'expired' } }
  );

  const { eventType, category, search } = req.query;
  const filter = {
    status: 'open',
    isLaunched: { $ne: false },
    expiresAt: { $gt: now }
  };

  if (category && category !== 'all') {
    filter.category = category;
  }

  if (eventType && eventType !== 'all') {
    const escapedType = eventType.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { eventType: { $regex: escapedType, $options: 'i' } },
      { category: { $regex: escapedType, $options: 'i' } }
    ];
  }

  if (search && typeof search === 'string') {
    const safeSearch = escapeRegex(search.trim().slice(0, 80));
    if (safeSearch) {
      const searchOr = [
        { title: { $regex: safeSearch, $options: 'i' } },
        { eventLocation: { $regex: safeSearch, $options: 'i' } },
        { eventType: { $regex: safeSearch, $options: 'i' } }
      ];
      if (filter.$or) {
        filter.$and = [{ $or: filter.$or }, { $or: searchOr }];
        delete filter.$or;
      } else {
        filter.$or = searchOr;
      }
    }
  }

  const orders = await Booking.find(filter)
    .sort({ expiresAt: 1 }) // Expiring soonest on top
    .limit(100)
    .populate('client', 'name city')
    .populate('service', 'name price category');

  // Strict PII & internal financial masking on public marketplace feed
  const ordersWithTimers = orders.map(order => {
    const obj = order.toObject();
    const remainingMs = new Date(order.expiresAt).getTime() - Date.now();
    obj.secondsRemaining = Math.max(0, Math.floor(remainingMs / 1000));
    obj.quotesCount = (order.quotations || []).length;
    delete obj.customerPhone;
    delete obj.customerEmail;
    delete obj.internalNotes;
    delete obj.notes;
    delete obj.payments;
    delete obj.quotations;
    delete obj.advancePaid;
    delete obj.balanceDue;
    delete obj.creatorPayoutRef;
    delete obj.expenses;
    delete obj.netMargin;
    delete obj.sellingPrice;
    obj.contactMasked = true;
    return obj;
  });

  res.status(200).json(
    ApiResponse.success(ordersWithTimers, 'Available marketplace orders retrieved successfully')
  );
});

// 2. Freelancer / Creator directly claims an order (atomic to prevent race conditions)
exports.claimOrder = asyncHandler(async (req, res, next) => {
  const { id } = req.params;
  const now = new Date();

  const existing = await Booking.findById(id).select('client customerEmail status isLaunched expiresAt');
  if (!existing) {
    return next(new ApiError(404, 'Order not found.'));
  }
  const isOwner =
    (existing.client && existing.client.toString() === req.user._id.toString()) ||
    (existing.customerEmail && existing.customerEmail.toLowerCase() === (req.user.email || '').toLowerCase());
  if (isOwner) {
    return next(new ApiError(400, 'You cannot claim an order that you posted.'));
  }

  const order = await Booking.findOneAndUpdate(
    {
      _id: id,
      status: 'open',
      isLaunched: { $ne: false },
      expiresAt: { $gt: now }
    },
    {
      $set: {
        status: 'claimed',
        claimedBy: req.user._id,
        assignedTo: req.user._id,
        claimedAt: now
      },
      $push: {
        notes: {
          content: `Order claimed by creator ${req.user.name}. Waiting for client advance payment to unlock contacts.`,
          addedBy: req.user._id,
          createdAt: now
        }
      }
    },
    { new: true }
  ).populate('client', 'name email phone city avatar');

  if (!order) {
    return next(new ApiError(400, 'This order is either already claimed by another creator, expired, or unavailable.'));
  }

  const isAdmin = req.user.role === 'admin';
  const payload = isAdmin ? order : maskOrderForCreator(order, req.user._id.toString());
  const unlocked = Boolean(payload.contactUnlocked || isAdmin);

  res.status(200).json(
    ApiResponse.success(
      payload,
      unlocked
        ? 'Congratulations! You have claimed this order. Client contact details unlocked.'
        : 'Order claimed! Client phone & email will unlock automatically once the client pays the advance.'
    )
  );
});

// 3. Provider submits a custom quotation
exports.submitQuotation = asyncHandler(async (req, res, next) => {
  const { id } = req.params;
  const { quotedPrice, deliverables, equipment, estimatedDays, message } = req.body;
  const now = new Date();

  if (!quotedPrice || Number(quotedPrice) <= 0) {
    return next(new ApiError(400, 'Please enter a valid quotation price'));
  }

  const order = await Booking.findOne({
    _id: id,
    status: 'open',
    isLaunched: { $ne: false },
    expiresAt: { $gt: now }
  });

  if (!order) {
    return next(new ApiError(404, 'This requirement is no longer accepting quotations or has expired.'));
  }

  if (order.client && order.client.toString() === req.user._id.toString()) {
    return next(new ApiError(400, 'You cannot submit a quotation on an order you posted.'));
  }

  const price = Number(quotedPrice);
  const rate = order.commissionRate !== undefined ? Number(order.commissionRate) : 10;
  const platformFee = Math.round((price * rate) / 100);
  const providerEarnings = Math.max(0, price - platformFee);

  const existingQuoteIndex = order.quotations.findIndex(
    q => q.provider && q.provider.toString() === req.user._id.toString()
  );

  const quotationData = {
    provider: req.user._id,
    providerName: req.user.name,
    providerEmail: req.user.email,
    providerPhone: req.user.phone || '',
    providerAvatar: req.user.avatar || '',
    providerRating: 5.0,
    quotedPrice: price,
    platformFee,
    providerEarnings,
    deliverables: Array.isArray(deliverables) ? deliverables : (deliverables ? deliverables.split(',').map(s => s.trim()) : []),
    equipment: equipment || '',
    estimatedDays: estimatedDays ? Number(estimatedDays) : 1,
    message: message || '',
    status: 'submitted',
    createdAt: now
  };

  if (existingQuoteIndex > -1) {
    order.quotations[existingQuoteIndex] = quotationData;
  } else {
    order.quotations.push(quotationData);
  }

  order.notes.push({
    content: `Quotation of ₹${price.toLocaleString()} submitted by provider ${req.user.name}.`,
    addedBy: req.user._id,
    createdAt: now
  });

  await order.save();

  const quotePayload = req.user.role === 'admin'
    ? order
    : maskOrderForCreator(order, req.user._id.toString());

  res.status(200).json(
    ApiResponse.success(quotePayload, 'Quotation submitted successfully! The client will review your quote.')
  );
});

// 4. Client accepts a provider's quotation
exports.acceptQuotation = asyncHandler(async (req, res, next) => {
  const { id, quoteId } = req.params;
  const now = new Date();

  const order = await Booking.findById(id);
  if (!order) {
    return next(new ApiError(404, 'Order not found'));
  }

  const isClient =
    (order.client && order.client.toString() === req.user._id.toString()) ||
    (order.customerEmail && order.customerEmail.toLowerCase() === (req.user.email || '').toLowerCase());
  const isAdmin = req.user.role === 'admin';

  if (!isClient && !isAdmin) {
    return next(new ApiError(403, 'Only the client who posted this enquiry can accept a quotation.'));
  }

  if (!['open', 'pending'].includes(order.status)) {
    return next(new ApiError(400, `Cannot accept a quotation on an order that is already ${order.status}.`));
  }

  const quote = order.quotations.id(quoteId);
  if (!quote) {
    return next(new ApiError(404, 'Quotation not found'));
  }

  order.quotations.forEach(q => {
    if (q._id.toString() === quoteId.toString()) {
      q.status = 'accepted';
    } else if (q.status === 'submitted') {
      q.status = 'rejected';
    }
  });

  order.selectedQuotation = quote._id;
  order.claimedBy = quote.provider;
  order.assignedTo = quote.provider;
  order.claimedAt = now;
  order.status = 'confirmed';
  const agreedPrice = Number(quote.quotedPrice) || order.sellingPrice || order.totalPrice || order.budget || 0;
  const rate = 10;
  const platformFee = Math.round((agreedPrice * rate) / 100);
  const creatorEarnings = Math.max(0, agreedPrice - platformFee);
  order.sellingPrice = agreedPrice;
  order.totalPrice = agreedPrice;
  order.budget = agreedPrice;
  order.commissionRate = rate;
  order.creatorCost = creatorEarnings;
  order.freelancerPayout = creatorEarnings;
  order.targetCreatorPayout = creatorEarnings;
  order.platformFee = platformFee;
  order.netMargin = Math.max(0, platformFee - (order.expenses || 0));
  order.balanceDue = Math.max(0, agreedPrice - (order.advancePaid || 0));
  order.creatorPayoutStatus = 'pending';

  order.notes.push({
    content: `Quotation accepted! Provider ${quote.providerName} confirmed for ₹${quote.quotedPrice.toLocaleString()}. Contacts unlock once advance payment is verified.`,
    addedBy: req.user._id,
    createdAt: now
  });

  await order.save();
  await order.populate('claimedBy', 'name email phone avatar skills city');

  const acceptPayload = isAdmin ? order : maskOrderForClient(order);
  const unlocked = Boolean(isAdmin || acceptPayload.contactUnlocked);

  res.status(200).json(
    ApiResponse.success(
      acceptPayload,
      unlocked
        ? 'Quotation accepted! Booking confirmed and contact details unlocked.'
        : 'Quotation accepted! Complete your advance payment to unlock the creator phone & WhatsApp.'
    )
  );
});

// 5. Get orders posted by the logged-in client
exports.getMyClientOrders = asyncHandler(async (req, res, next) => {
  const orders = await Booking.find({
    $or: [
      { client: req.user._id },
      { customerEmail: req.user.email }
    ]
  })
    .sort({ createdAt: -1 })
    .populate('claimedBy', 'name email phone avatar skills city')
    .populate('quotations.provider', 'name email phone avatar skills city')
    .populate('service', 'name price');

  const sanitizedOrders = req.user.role === 'admin'
    ? orders
    : orders.map((ord) => maskOrderForClient(ord));

  res.status(200).json(
    ApiResponse.success(sanitizedOrders, 'Client orders retrieved successfully')
  );
});

// 6. Get orders claimed / quoted by the logged-in freelancer
exports.getMyFreelancerOrders = asyncHandler(async (req, res, next) => {
  const orders = await Booking.find({
    $or: [
      { claimedBy: req.user._id },
      { 'quotations.provider': req.user._id }
    ]
  })
    .sort({ claimedAt: -1, createdAt: -1 })
    .populate('client', 'name email phone avatar')
    .populate('service', 'name price');

  const totalClaimed = orders.filter(o => o.claimedBy && o.claimedBy.toString() === req.user._id.toString()).length;
  let totalEarnings = 0;
  let completedCount = 0;
  let activeCount = 0;

  const myId = req.user._id.toString();
  orders.forEach(ord => {
    if (ord.claimedBy && ord.claimedBy.toString() === myId) {
      if (ord.status === 'completed') {
        // Only count real earnings once client payment is verified 100% or payout is settled
        if (ord.creatorPayoutStatus === 'paid' || ord.paymentStatus === 'fully_paid') {
          const ordPrice = ord.totalPrice || ord.budget || 0;
          const ordFee = ord.platformFee ?? Math.round(ordPrice * 0.10);
          totalEarnings += (ord.freelancerPayout ?? Math.max(0, ordPrice - ordFee));
        }
        completedCount++;
      } else if (ord.status === 'claimed' || ord.status === 'confirmed' || ord.status === 'in_progress') {
        activeCount++;
      }
    }
  });

  // Mask client PII, payments, internal notes & competing quotes unless advance payment is verified
  const sanitizedOrders = req.user.role === 'admin'
    ? orders
    : orders.map((ord) => maskOrderForCreator(ord, myId));

  res.status(200).json(
    ApiResponse.success({
      orders: sanitizedOrders,
      stats: {
        totalClaimed,
        completedCount,
        activeCount,
        totalEarnings
      }
    }, 'Freelancer orders retrieved successfully')
  );
});

// 7. Complete an order (releases payout)
exports.completeOrder = asyncHandler(async (req, res, next) => {
  const { id } = req.params;

  const order = await Booking.findById(id);
  if (!order) {
    return next(new ApiError(404, 'Order not found'));
  }

  const isClient =
    (order.client && order.client.toString() === req.user._id.toString()) ||
    (order.customerEmail && order.customerEmail.toLowerCase() === (req.user.email || '').toLowerCase());
  const isFreelancer = order.claimedBy && order.claimedBy.toString() === req.user._id.toString();
  const isAdmin = req.user.role === 'admin';

  if (!isClient && !isFreelancer && !isAdmin) {
    return next(new ApiError(403, 'You are not authorized to mark this order as completed.'));
  }

  if (order.status === 'completed') {
    return next(new ApiError(400, 'This order is already marked as completed.'));
  }

  if (!['claimed', 'confirmed', 'in_progress'].includes(order.status)) {
    return next(new ApiError(400, `Cannot complete an order while its status is ${order.status}.`));
  }

  const totalOrderVal = order.sellingPrice || order.totalPrice || order.budget || 0;
  const remainingDue = Math.max(0, totalOrderVal - (order.advancePaid || 0));
  const isClientFullyPaid = order.paymentStatus === 'fully_paid' || (totalOrderVal > 0 && remainingDue <= 0);

  // SECURITY: Block clients and creators from marking unpaid orders completed (admin may override for offline cash orders)
  if (!isAdmin && !isClientFullyPaid) {
    const msg = isClient
      ? `Please complete full payment (₹${remainingDue.toLocaleString('en-IN')} remaining) before marking this shoot as completed.`
      : `Awaiting full client payment (₹${remainingDue.toLocaleString('en-IN')} remaining). You can mark this order completed once 100% payment is received.`;
    return next(new ApiError(400, msg));
  }

  order.status = 'completed';

  if (order.fulfillmentType === 'in_house') {
    order.creatorPayoutStatus = 'not_applicable';
  } else if (order.claimedBy && (order.creatorCost || order.freelancerPayout) > 0) {
    order.creatorPayoutStatus = isClientFullyPaid ? 'eligible' : 'pending';
  }
  order.notes.push({
    content: `Order marked as completed by ${req.user.name} (${req.user.role}).${
      order.fulfillmentType !== 'in_house'
        ? isClientFullyPaid
          ? ' Creator payout is now eligible for settlement.'
          : ' Creator payout is held in escrow until 100% client balance is collected.'
        : ''
    }`,
    addedBy: req.user._id,
    createdAt: new Date()
  });

  await order.save();

  // Note: User.totalEarnings is incremented inside settleCreatorPayout when Admin actually pays out the creator.

  res.status(200).json(
    ApiResponse.success(
      order,
      isClientFullyPaid
        ? 'Order completed! Creator payout is now eligible for settlement.'
        : 'Order completed (admin override). Creator payout held until 100% payment is verified.'
    )
  );
});

// 8. Cancel client order
exports.cancelOrder = asyncHandler(async (req, res, next) => {
  const { id } = req.params;

  const order = await Booking.findById(id);
  if (!order) {
    return next(new ApiError(404, 'Order not found'));
  }

  const isClient =
    (order.client && order.client.toString() === req.user._id.toString()) ||
    (order.customerEmail && order.customerEmail.toLowerCase() === (req.user.email || '').toLowerCase());
  const isAdmin = req.user.role === 'admin';

  if (!isClient && !isAdmin) {
    return next(new ApiError(403, 'You can only cancel your own posted orders.'));
  }

  if (order.status === 'completed' || order.status === 'cancelled') {
    return next(new ApiError(400, `Cannot cancel an order that is already ${order.status}.`));
  }

  order.status = 'cancelled';
  order.notes.push({
    content: `Order cancelled by ${req.user.name}.`,
    addedBy: req.user._id,
    createdAt: new Date()
  });

  await order.save();

  res.status(200).json(
    ApiResponse.success(order, 'Order cancelled successfully')
  );
});

// 9. Get Platform Marketplace Financial & Commission Statistics
exports.getMarketplaceStats = asyncHandler(async (req, res, next) => {
  const totalOrders = await Booking.countDocuments();
  const confirmedOrders = await Booking.countDocuments({ status: { $in: ['confirmed', 'claimed', 'in_progress', 'completed'] } });
  const completedOrders = await Booking.countDocuments({ status: 'completed' });
  const openOrders = await Booking.countDocuments({ status: 'open', expiresAt: { $gt: new Date() } });

  const financialAgg = await Booking.aggregate([
    {
      $group: {
        _id: null,
        grossMerchandiseValue: { $sum: '$totalPrice' },
        totalPlatformCommission: { $sum: '$platformFee' },
        totalCreatorPayouts: { $sum: '$freelancerPayout' }
      }
    }
  ]);

  const financials = financialAgg[0] || {
    grossMerchandiseValue: 0,
    totalPlatformCommission: 0,
    totalCreatorPayouts: 0
  };

  res.status(200).json(
    ApiResponse.success({
      totalOrders,
      confirmedOrders,
      completedOrders,
      openOrders,
      financials
    }, 'Marketplace statistics retrieved successfully')
  );
});

// 10. Launch order to Creator Marketplace (Admin Only)
exports.launchOrderToMarketplace = asyncHandler(async (req, res, next) => {
  const { id } = req.params;
  const { expiryHours, budget, targetCreatorPayout, advancePercent, notes } = req.body;

  const booking = await Booking.findById(id);
  if (!booking) {
    return next(new ApiError(404, 'Booking order not found'));
  }

  const selling = Number(budget) || booking.totalPrice || booking.budget || 0;
  booking.sellingPrice = selling;
  booking.totalPrice = selling;
  booking.budget = selling;
  if (advancePercent !== undefined) {
    booking.advancePercent = Math.min(100, Math.max(0, Number(advancePercent)));
  }

  // Enforce flat 10% platform fee / 90% creator payout split
  const rate = 10;
  booking.commissionRate = rate;
  booking.platformFee = Math.round((selling * rate) / 100);
  booking.freelancerPayout = Math.max(0, selling - booking.platformFee);
  booking.targetCreatorPayout = booking.freelancerPayout;

  booking.netMargin = Math.max(0, booking.platformFee - (booking.expenses || 0));
  booking.fulfillmentType = 'creator_network';
  booking.creatorPayoutStatus = 'pending';

  const hours = expiryHours ? Number(expiryHours) : (booking.expiryHours || 24);
  booking.expiryHours = hours;
  booking.expiresAt = new Date(Date.now() + hours * 60 * 60 * 1000);
  booking.status = 'open';
  booking.isLaunched = true;
  booking.adminApproved = true;
  booking.launchedAt = new Date();
  booking.launchedBy = req.user._id;

  if (notes) {
    booking.notes = booking.notes || [];
    booking.notes.push({
      content: notes,
      addedBy: req.user._id,
      createdAt: new Date()
    });
  }

  await booking.save();

  if (booking.service) {
    await booking.populate('service', 'name price category');
  }
  if (booking.client) {
    await booking.populate('client', 'name email phone avatar');
  }

  res.status(200).json(
    ApiResponse.success(booking, 'Order successfully approved and launched to Creator Dashboard!')
  );
});

// 11. Fulfill Order In-House (Admin / Internal Core Team)
exports.fulfillInHouse = asyncHandler(async (req, res, next) => {
  const { id } = req.params;
  const { assignedTo, expenses = 0, advancePercent, internalNotes } = req.body;

  const booking = await Booking.findById(id);
  if (!booking) {
    return next(new ApiError(404, 'Booking order not found'));
  }

  const selling = booking.totalPrice || booking.budget || 0;
  const directExpenses = Number(expenses) || 0;
  const margin = Math.max(0, selling - directExpenses);

  booking.fulfillmentType = 'in_house';
  booking.status = 'confirmed';
  booking.adminApproved = true;
  booking.isLaunched = false; // Never exposed to external creator marketplace
  booking.sellingPrice = selling;
  booking.expenses = directExpenses;
  booking.creatorCost = 0;
  booking.netMargin = margin;
  booking.creatorPayoutStatus = 'not_applicable';
  if (advancePercent !== undefined) {
    booking.advancePercent = Math.min(100, Math.max(0, Number(advancePercent)));
  }
  booking.assignedTo = assignedTo || req.user._id;
  booking.claimedBy = assignedTo || req.user._id;
  booking.claimedAt = new Date();
  if (internalNotes) booking.internalNotes = internalNotes;

  booking.notes = booking.notes || [];
  booking.notes.push({
    content: `Assigned for In-House Fulfillment. Studio Selling Price: ₹${selling.toLocaleString()}, Expenses: ₹${directExpenses.toLocaleString()}, Retained Margin: ₹${margin.toLocaleString()}.`,
    addedBy: req.user._id,
    createdAt: new Date()
  });

  await booking.save();

  if (booking.service) {
    await booking.populate('service', 'name price category');
  }
  if (booking.client) {
    await booking.populate('client', 'name email phone avatar');
  }
  if (booking.assignedTo) {
    await booking.populate('assignedTo', 'name email phone avatar role');
  }

  res.status(200).json(
    ApiResponse.success(booking, 'Order assigned for In-House Fulfillment! Retained 100% margin.')
  );
});

// 12. Customer Submits Advance / Balance Payment (UPI UTR or Demo/Razorpay Checkout)
exports.submitOrderPayment = asyncHandler(async (req, res, next) => {
  const { id } = req.params;
  const { type = 'advance', amount, method = 'upi_manual', referenceId, notes } = req.body;

  const booking = await Booking.findById(id);
  if (!booking) {
    return next(new ApiError(404, 'Booking order not found'));
  }

  const isClient = (booking.client && booking.client.toString() === req.user._id.toString()) ||
    (booking.customerEmail === req.user.email);
  const isAdmin = req.user.role === 'admin';

  if (!isClient && !isAdmin) {
    return next(new ApiError(403, 'Not authorized to pay for this order'));
  }

  const totalOrderPrice = booking.sellingPrice || booking.totalPrice || booking.budget || 0;
  const currentPaid = booking.advancePaid || 0;
  const remaining = Math.max(0, totalOrderPrice - currentPaid);

  const payAmount = Number(amount);
  if (!payAmount || payAmount <= 0) {
    return next(new ApiError(400, 'Please provide a valid payment amount'));
  }
  if (payAmount > remaining + 1) {
    return next(new ApiError(400, `Payment amount exceeds remaining balance of ₹${remaining.toLocaleString()}`));
  }

  if (method === 'upi_manual' && (!referenceId || referenceId.trim().length < 6)) {
    return next(new ApiError(400, 'Please enter a valid 12-digit UPI UTR / Transaction Reference ID'));
  }

  // SECURITY: Never allow clients to self-verify fake demo payments in production.
  // Only Admins or explicit non-production dev mode (ALLOW_DEMO_PAYMENTS=true) can auto-verify.
  const allowDemoAutoVerify =
    method === 'demo_gateway' &&
    process.env.NODE_ENV !== 'production' &&
    process.env.ALLOW_DEMO_PAYMENTS === 'true';

  if (method === 'demo_gateway' && !isAdmin && !allowDemoAutoVerify) {
    return next(new ApiError(400, 'Online demo checkout is disabled in production. Please pay via UPI and submit your 12-digit UTR for verification.'));
  }

  const autoVerify = isAdmin || allowDemoAutoVerify;
  const paymentEntry = {
    type: ['advance', 'balance', 'full'].includes(type) ? type : 'advance',
    amount: payAmount,
    method: ['upi_manual', 'demo_gateway', 'razorpay'].includes(method) ? method : 'upi_manual',
    referenceId: referenceId ? referenceId.trim() : `DEMO-${Date.now().toString().slice(-8)}`,
    status: autoVerify ? 'verified' : 'pending_verification',
    notes: notes || '',
    verifiedBy: autoVerify ? req.user._id : undefined,
    verifiedAt: autoVerify ? new Date() : undefined,
    createdAt: new Date()
  };

  booking.payments = booking.payments || [];
  booking.payments.push(paymentEntry);

  if (autoVerify) {
    booking.advancePaid = currentPaid + payAmount;
    booking.balanceDue = Math.max(0, totalOrderPrice - booking.advancePaid);
    booking.paymentStatus = booking.balanceDue <= 0 ? 'fully_paid' : 'advance_paid';

    // Automatically unlock creator payout if order is already completed & 100% paid
    if (
      booking.paymentStatus === 'fully_paid' &&
      booking.status === 'completed' &&
      booking.fulfillmentType !== 'in_house' &&
      booking.creatorPayoutStatus === 'pending' &&
      (booking.creatorCost || booking.freelancerPayout || 0) > 0
    ) {
      booking.creatorPayoutStatus = 'eligible';
    }
  } else if (booking.paymentStatus === 'unpaid') {
    booking.paymentStatus = 'verification_pending';
  }

  booking.notes = booking.notes || [];
  booking.notes.push({
    content: autoVerify
      ? `Payment of ₹${payAmount.toLocaleString()} (${paymentEntry.type}) verified via ${paymentEntry.method}. Ref: ${paymentEntry.referenceId}.`
      : `Customer submitted ${paymentEntry.type} payment of ₹${payAmount.toLocaleString()} via UPI (UTR: ${paymentEntry.referenceId}) — awaiting Admin verification.`,
    addedBy: req.user._id,
    createdAt: new Date()
  });

  await booking.save();

  res.status(200).json(
    ApiResponse.success(
      booking,
      autoVerify
        ? `Payment of ₹${payAmount.toLocaleString()} confirmed!`
        : `Payment reference submitted! Admin will verify UTR ${paymentEntry.referenceId} shortly.`
    )
  );
});

// 13. Admin Verifies or Rejects a Pending Customer Payment
exports.verifyOrderPayment = asyncHandler(async (req, res, next) => {
  const { id, paymentId } = req.params;
  const { action = 'verify', notes } = req.body; // 'verify' | 'reject'

  const booking = await Booking.findById(id);
  if (!booking) {
    return next(new ApiError(404, 'Booking order not found'));
  }

  const payment = booking.payments.id(paymentId);
  if (!payment) {
    return next(new ApiError(404, 'Payment record not found'));
  }

  if (payment.status !== 'pending_verification') {
    return next(new ApiError(400, `Payment is already ${payment.status}`));
  }

  const totalOrderPrice = booking.sellingPrice || booking.totalPrice || booking.budget || 0;

  if (action === 'reject') {
    payment.status = 'rejected';
    payment.notes = notes || payment.notes;
    payment.verifiedBy = req.user._id;
    payment.verifiedAt = new Date();

    const hasVerified = booking.payments.some(p => p.status === 'verified');
    const hasOtherPending = booking.payments.some(p => p.status === 'pending_verification' && p._id.toString() !== paymentId);
    if (!hasVerified && !hasOtherPending) {
      booking.paymentStatus = 'unpaid';
    } else if (hasVerified) {
      booking.paymentStatus = (booking.balanceDue || 0) <= 0 ? 'fully_paid' : 'advance_paid';
    }

    booking.notes.push({
      content: `Payment of ₹${payment.amount.toLocaleString()} (Ref: ${payment.referenceId}) was rejected by Admin.${notes ? ` Reason: ${notes}` : ''}`,
      addedBy: req.user._id,
      createdAt: new Date()
    });
  } else {
    payment.status = 'verified';
    payment.verifiedBy = req.user._id;
    payment.verifiedAt = new Date();

    const totalVerified = booking.payments
      .filter(p => p.status === 'verified')
      .reduce((sum, p) => sum + (p.amount || 0), 0);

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

    booking.notes.push({
      content: `Admin verified ₹${payment.amount.toLocaleString()} payment (Ref: ${payment.referenceId}). Balance due: ₹${booking.balanceDue.toLocaleString()}.`,
      addedBy: req.user._id,
      createdAt: new Date()
    });
  }

  await booking.save();

  res.status(200).json(
    ApiResponse.success(booking, action === 'reject' ? 'Payment rejected.' : 'Payment verified and credited to order!')
  );
});

// 14. Admin Settles Creator Payout for Completed Order
exports.settleCreatorPayout = asyncHandler(async (req, res, next) => {
  const { id } = req.params;
  const { payoutRef, notes } = req.body;

  const booking = await Booking.findById(id);
  if (!booking) {
    return next(new ApiError(404, 'Booking order not found'));
  }

  if (booking.fulfillmentType === 'in_house') {
    return next(new ApiError(400, 'In-house orders do not require external creator payout settlement.'));
  }

  if (booking.status !== 'completed') {
    return next(new ApiError(400, 'Order must be marked completed before releasing creator payout.'));
  }

  const totalOrderPrice = booking.sellingPrice || booking.totalPrice || booking.budget || 0;
  const remaining = Math.max(0, totalOrderPrice - (booking.advancePaid || 0));
  if (booking.paymentStatus !== 'fully_paid' && remaining > 0) {
    return next(new ApiError(400, `Cannot settle creator payout yet: ₹${remaining.toLocaleString()} client balance is still unpaid.`));
  }

  if (booking.creatorPayoutStatus === 'paid') {
    return next(new ApiError(400, 'Creator payout has already been settled for this order.'));
  }

  const payoutAmount = booking.creatorCost || booking.freelancerPayout || 0;

  booking.creatorPayoutStatus = 'paid';
  booking.creatorPayoutRef = payoutRef ? payoutRef.trim() : `PAYOUT-${Date.now().toString().slice(-8)}`;
  booking.creatorPaidAt = new Date();
  booking.creatorPaidBy = req.user._id;

  booking.notes = booking.notes || [];
  booking.notes.push({
    content: `Creator payout of ₹${payoutAmount.toLocaleString()} settled by Admin. Ref/UTR: ${booking.creatorPayoutRef}.${notes ? ` ${notes}` : ''}`,
    addedBy: req.user._id,
    createdAt: new Date()
  });

  await booking.save();

  // Record real settled payout inside the creator's cumulative totalEarnings
  if (booking.claimedBy && payoutAmount > 0) {
    await User.findByIdAndUpdate(booking.claimedBy, {
      $inc: { totalEarnings: payoutAmount }
    });
  }

  if (booking.claimedBy) {
    await booking.populate('claimedBy', 'name email phone payoutDetails');
  }

  res.status(200).json(
    ApiResponse.success(booking, `Creator payout of ₹${payoutAmount.toLocaleString()} marked as Paid!`)
  );
});
