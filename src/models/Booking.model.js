const mongoose = require('mongoose');

const bookingSchema = new mongoose.Schema({
  customerName: {
    type: String,
    required: [true, 'Customer name is required'],
    trim: true,
    maxlength: [100, 'Name cannot exceed 100 characters']
  },
  customerEmail: {
    type: String,
    required: [true, 'Customer email is required'],
    trim: true,
    lowercase: true,
    match: [
      /^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,3})+$/,
      'Please enter a valid email'
    ]
  },
  customerPhone: {
    type: String,
    required: [true, 'Customer phone is required'],
    trim: true
  },
  service: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Service',
    required: false
  },
  title: {
    type: String,
    trim: true,
    maxlength: [150, 'Title cannot exceed 150 characters']
  },
  client: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  claimedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  claimedAt: {
    type: Date
  },
  category: {
    type: String,
    default: 'photography',
    trim: true
  },
  eventType: {
    type: String,
    required: [true, 'Event or service type is required'],
    trim: true,
    maxlength: [150, 'Event or service type cannot exceed 150 characters']
  },
  eventDate: {
    type: Date,
    required: [true, 'Event date is required']
  },
  eventLocation: {
    type: String,
    required: [true, 'Event location is required'],
    trim: true,
    maxlength: [200, 'Location cannot exceed 200 characters']
  },
  eventDuration: {
    type: String,
    default: 'Full Day',
    trim: true
  },
  guestCount: {
    type: Number,
    min: [1, 'Guest count must be at least 1'],
    max: [5000, 'Guest count cannot exceed 5000']
  },
  budget: {
    type: Number,
    min: [0, 'Budget must be a positive number']
  },
  commissionRate: {
    type: Number,
    default: 10, // 10% platform commission
    min: 0,
    max: 100
  },
  platformFee: {
    type: Number,
    default: 0
  },
  freelancerPayout: {
    type: Number,
    default: 0
  },
  expiresAt: {
    type: Date
  },
  expiryHours: {
    type: Number,
    default: 24 // Default 24 hours expiry
  },
  message: {
    type: String,
    maxlength: [2000, 'Message cannot exceed 2000 characters']
  },
  status: {
    type: String,
    enum: ['open', 'pending', 'claimed', 'confirmed', 'in_progress', 'completed', 'cancelled', 'expired'],
    default: 'pending'
  },
  isLaunched: {
    type: Boolean,
    default: false
  },
  adminApproved: {
    type: Boolean,
    default: false
  },
  fulfillmentType: {
    type: String,
    enum: ['in_house', 'creator_network', 'unassigned'],
    default: 'unassigned'
  },
  sellingPrice: {
    type: Number,
    min: 0
  },
  targetCreatorPayout: {
    type: Number,
    min: 0
  },
  creatorCost: {
    type: Number,
    min: 0
  },
  expenses: {
    type: Number,
    default: 0,
    min: 0
  },
  netMargin: {
    type: Number
  },
  internalNotes: {
    type: String,
    trim: true
  },
  launchedAt: {
    type: Date
  },
  launchedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  totalPrice: {
    type: Number,
    min: [0, 'Total price must be a positive number']
  },
  advancePercent: {
    type: Number,
    default: 30,
    min: 0,
    max: 100
  },
  advancePaid: {
    type: Number,
    default: 0,
    min: [0, 'Advance paid must be a positive number']
  },
  balanceDue: {
    type: Number,
    min: [0, 'Balance due must be a positive number']
  },
  paymentStatus: {
    type: String,
    enum: ['unpaid', 'verification_pending', 'advance_paid', 'fully_paid'],
    default: 'unpaid'
  },
  payments: [{
    type: {
      type: String,
      enum: ['advance', 'balance', 'full'],
      required: true
    },
    amount: {
      type: Number,
      required: true,
      min: 1
    },
    method: {
      type: String,
      enum: ['upi_manual', 'demo_gateway', 'razorpay'],
      default: 'upi_manual'
    },
    referenceId: {
      type: String,
      trim: true
    },
    razorpayOrderId: {
      type: String,
      trim: true
    },
    status: {
      type: String,
      enum: ['pending_verification', 'verified', 'rejected'],
      default: 'pending_verification'
    },
    notes: {
      type: String,
      trim: true
    },
    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    verifiedAt: Date,
    createdAt: {
      type: Date,
      default: Date.now
    }
  }],
  creatorPayoutStatus: {
    type: String,
    enum: ['not_applicable', 'pending', 'eligible', 'paid'],
    default: 'pending'
  },
  creatorPayoutRef: {
    type: String,
    trim: true
  },
  creatorPaidAt: Date,
  creatorPaidBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  assignedTo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  // Bidding & Quotation System for multi-provider marketplace
  quotations: [{
    provider: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    providerName: {
      type: String,
      required: true
    },
    providerEmail: String,
    providerPhone: String,
    providerAvatar: String,
    providerRating: {
      type: Number,
      default: 5.0
    },
    quotedPrice: {
      type: Number,
      required: true,
      min: 0
    },
    platformFee: {
      type: Number,
      default: 0
    },
    providerEarnings: {
      type: Number,
      default: 0
    },
    deliverables: [{
      type: String
    }],
    equipment: {
      type: String,
      default: ''
    },
    estimatedDays: {
      type: Number,
      default: 1
    },
    message: {
      type: String,
      default: ''
    },
    status: {
      type: String,
      enum: ['submitted', 'accepted', 'rejected'],
      default: 'submitted'
    },
    createdAt: {
      type: Date,
      default: Date.now
    }
  }],
  selectedQuotation: {
    type: mongoose.Schema.Types.ObjectId
  },
  notes: [{
    content: String,
    addedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    createdAt: {
      type: Date,
      default: Date.now
    }
  }],
  contractSent: {
    type: Boolean,
    default: false
  },
  contractSigned: {
    type: Boolean,
    default: false
  }
}, {
  timestamps: true
});

// Auto-calculate fees, balance due, and expiration before saving
bookingSchema.pre('save', function(next) {
  const price = this.sellingPrice || this.totalPrice || this.budget || 0;
  if (price > 0) {
    if (!this.totalPrice) this.totalPrice = price;
    if (!this.sellingPrice) this.sellingPrice = price;

    // Only apply default 10/90 split if Admin/Quotation hasn't set custom creatorCost or targetCreatorPayout
    if (this.fulfillmentType === 'in_house') {
      this.freelancerPayout = 0;
      this.platformFee = Math.max(0, price - (this.expenses || 0));
    } else if (this.creatorCost !== undefined && this.creatorCost !== null) {
      this.freelancerPayout = this.creatorCost;
      this.platformFee = Math.max(0, price - this.creatorCost);
    } else if (this.targetCreatorPayout !== undefined && this.targetCreatorPayout !== null) {
      this.freelancerPayout = this.targetCreatorPayout;
      this.platformFee = Math.max(0, price - this.targetCreatorPayout);
    } else if (this.isNew || !this.freelancerPayout) {
      const rate = this.commissionRate !== undefined ? this.commissionRate : 10;
      this.platformFee = Math.round((price * rate) / 100);
      this.freelancerPayout = Math.max(0, price - this.platformFee);
    }

    this.balanceDue = Math.max(0, price - (this.advancePaid || 0));
  }

  if (!this.expiresAt) {
    const hours = this.expiryHours || 24;
    this.expiresAt = new Date(Date.now() + hours * 60 * 60 * 1000);
  }

  next();
});

// Indexes for high performance querying
bookingSchema.index({ status: 1, expiresAt: 1 });
bookingSchema.index({ category: 1 });
bookingSchema.index({ eventType: 1 });
bookingSchema.index({ claimedBy: 1 });
bookingSchema.index({ client: 1 });
bookingSchema.index({ customerEmail: 1 });
bookingSchema.index({ eventDate: 1 });

// Virtual for balance calculation
bookingSchema.virtual('remainingBalance').get(function() {
  return (this.totalPrice || 0) - (this.advancePaid || 0);
});

module.exports = mongoose.model('Booking', bookingSchema);
