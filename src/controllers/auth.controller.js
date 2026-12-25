const User = require('../models/User.model');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const ApiResponse = require('../utils/ApiResponse');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/ApiError');

// Generate HS256 JWT token
const signToken = (id) => {
  return jwt.sign({ id }, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: process.env.JWT_EXPIRE || '7d'
  });
};

const ALLOWED_PUBLIC_ROLES = new Set(['client', 'freelancer', 'photographer']);

// Register user
exports.register = asyncHandler(async (req, res, next) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const name = String(req.body.name || '').trim();
  const phone = req.body.phone ? String(req.body.phone).trim() : '';
  const city = req.body.city ? String(req.body.city).trim().slice(0, 100) : '';
  const bio = req.body.bio ? String(req.body.bio).trim().slice(0, 500) : '';
  const rawSkills = req.body.skills;
  const skills = Array.isArray(rawSkills)
    ? rawSkills.filter((s) => typeof s === 'string').map((s) => s.trim().slice(0, 50)).filter(Boolean).slice(0, 20)
    : typeof rawSkills === 'string'
      ? rawSkills.split(',').map((s) => s.trim().slice(0, 50)).filter(Boolean).slice(0, 20)
      : [];

  // Check if user already exists (generic status to prevent enumeration quirks)
  const existingUser = await User.findOne({ email });
  if (existingUser) {
    return next(new ApiError(409, 'User with this email already exists'));
  }

  // Strictly whitelist self-assigned roles (never allow admin or unexpected roles)
  const requestedRole = typeof req.body.role === 'string' ? req.body.role.trim().toLowerCase() : 'client';
  const safeRole = ALLOWED_PUBLIC_ROLES.has(requestedRole) ? requestedRole : 'client';

  const newUser = await User.create({
    name,
    email,
    password,
    role: safeRole,
    phone,
    city,
    skills,
    bio
  });

  const token = signToken(newUser._id);
  newUser.password = undefined;

  res.status(201).json(
    ApiResponse.created({
      token,
      user: newUser
    }, 'User registered successfully')
  );
});

// Login user
exports.login = asyncHandler(async (req, res, next) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    return next(new ApiError(400, 'Please provide email and password'));
  }

  const user = await User.findOne({ email }).select('+password');

  if (!user || !(await user.comparePassword(password))) {
    return next(new ApiError(401, 'Incorrect email or password'));
  }

  if (!user.isActive) {
    return next(new ApiError(403, 'Your account has been deactivated. Please contact support.'));
  }

  user.lastLogin = new Date();
  await user.save({ validateBeforeSave: false });

  const token = signToken(user._id);
  user.password = undefined;

  res.status(200).json(
    ApiResponse.success({
      token,
      user
    }, 'Login successful')
  );
});

// Get current user
exports.getMe = asyncHandler(async (req, res, next) => {
  const user = await User.findById(req.user.id);
  res.status(200).json(
    ApiResponse.success(user, 'User retrieved successfully')
  );
});

// Update password (invalidates previously issued JWTs via passwordChangedAt hook)
exports.updatePassword = asyncHandler(async (req, res, next) => {
  const { currentPassword, newPassword } = req.body;

  if (typeof currentPassword !== 'string' || typeof newPassword !== 'string') {
    return next(new ApiError(400, 'Please provide valid current and new passwords'));
  }

  if (currentPassword === newPassword) {
    return next(new ApiError(400, 'New password must be different from your current password'));
  }

  const user = await User.findById(req.user.id).select('+password');
  if (!user || !(await user.comparePassword(currentPassword))) {
    return next(new ApiError(401, 'Current password is incorrect'));
  }

  user.password = newPassword;
  await user.save();

  // Issue a fresh token so the active session continues smoothly
  const token = signToken(user._id);
  user.password = undefined;

  res.status(200).json(
    ApiResponse.success({ token, user }, 'Password updated successfully')
  );
});

// Logout
exports.logout = asyncHandler(async (req, res, next) => {
  res.status(200).json(
    ApiResponse.success(null, 'Logout successful')
  );
});

// Get all users (admin)
exports.getAllUsers = asyncHandler(async (req, res, next) => {
  const users = await User.find({ isActive: true }).select('-password');
  res.status(200).json(
    ApiResponse.success(users, 'Users retrieved successfully')
  );
});

// Delete user (admin)
exports.deleteUser = asyncHandler(async (req, res, next) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return next(new ApiError(400, 'Invalid user ID'));
  }
  if (req.params.id === req.user.id.toString()) {
    return next(new ApiError(400, 'You cannot delete your own admin account'));
  }

  const user = await User.findByIdAndDelete(req.params.id);
  if (!user) {
    return next(new ApiError(404, 'User not found'));
  }

  res.status(200).json(
    ApiResponse.success(null, 'User deleted successfully')
  );
});

// Update logged-in user's payout details (UPI / Bank)
exports.updatePayoutDetails = asyncHandler(async (req, res, next) => {
  const cleanStr = (val, maxLen) => (typeof val === 'string' ? val.trim().slice(0, maxLen) : '');

  const upiId = cleanStr(req.body.upiId, 100);
  const accountHolderName = cleanStr(req.body.accountHolderName, 100);
  const accountNumber = cleanStr(req.body.accountNumber, 32).replace(/[^0-9]/g, '');
  const ifscCode = cleanStr(req.body.ifscCode, 11).toUpperCase();

  if (upiId && !/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z]{2,32}$/.test(upiId)) {
    return next(new ApiError(400, 'Please enter a valid UPI ID (e.g. name@okaxis)'));
  }
  if (ifscCode && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifscCode)) {
    return next(new ApiError(400, 'Please enter a valid 11-character IFSC code'));
  }

  const user = await User.findByIdAndUpdate(
    req.user._id,
    {
      payoutDetails: {
        upiId,
        accountHolderName,
        accountNumber,
        ifscCode
      }
    },
    { new: true, runValidators: true }
  ).select('-password');

  res.status(200).json(
    ApiResponse.success({ user }, 'Payout details updated successfully')
  );
});
