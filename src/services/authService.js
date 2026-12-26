const crypto = require('crypto');
const prisma = require('../config/prisma');
const bcrypt = require('bcryptjs');
const { generateToken } = require('../utils/jwt');
const { sendPasswordResetEmail } = require('./emailService');

const SALT_ROUNDS = 12;
const RESET_OTP_EXPIRY_MINUTES = 15;
const MAX_OTP_ATTEMPTS = 5;

/**
 * Service to register a new user along with their default user profile.
 */
const registerUser = async ({
  email,
  password,
  baseCurrency = 'INR',
  monthlyStatedIncome = 0.00,
  savingsTargetPercentage = 20.00,
  riskTolerance = 'MODERATE',
  notificationPreferences,
}) => {
  const normalizedEmail = email.trim().toLowerCase();

  // Check email uniqueness
  const existingUser = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });

  if (existingUser) {
    const error = new Error('Email is already registered');
    error.statusCode = 409;
    throw error;
  }

  // Hash password
  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

  // Execute in a transaction to guarantee both user and default profile creation
  const newUser = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email: normalizedEmail,
        passwordHash,
      },
    });

    const defaultPreferences = notificationPreferences || {
      budget_threshold_pct: 80,
      forecast_warnings: true,
      email_alerts: false,
      in_app_alerts: true,
    };

    const profile = await tx.userProfile.create({
      data: {
        userId: user.id,
        baseCurrency,
        monthlyStatedIncome,
        savingsTargetPercentage,
        riskTolerance,
        notificationPreferences: defaultPreferences,
      },
    });

    return {
      id: user.id,
      email: user.email,
      role: user.role,
      status: user.status,
      createdAt: user.createdAt,
      profile: {
        id: profile.id,
        baseCurrency: profile.baseCurrency,
        monthlyStatedIncome: profile.monthlyStatedIncome,
        savingsTargetPercentage: profile.savingsTargetPercentage,
        riskTolerance: profile.riskTolerance,
        notificationPreferences: profile.notificationPreferences,
      },
    };
  });

  return newUser;
};

/**
 * Service to authenticate user with email and password and issue JWT token.
 * 
 * @param {Object} credentials
 * @param {string} credentials.email
 * @param {string} credentials.password
 * @returns {Object} Authenticated user details and JWT token
 */
const loginUser = async ({ email, password }) => {
  const normalizedEmail = email.trim().toLowerCase();

  // Find user by email including their profile
  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    include: {
      profile: true,
    },
  });

  // Generic credential error to avoid leaking whether email exists
  if (!user || user.deletedAt) {
    const error = new Error('Invalid email or password');
    error.statusCode = 401;
    throw error;
  }

  // Check account status
  if (user.status !== 'ACTIVE') {
    const error = new Error(`Account is ${user.status.toLowerCase()}`);
    error.statusCode = 403;
    throw error;
  }

  // Verify password
  const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
  if (!isPasswordValid) {
    const error = new Error('Invalid email or password');
    error.statusCode = 401;
    throw error;
  }

  // Generate JWT token
  const token = generateToken({
    userId: user.id,
    email: user.email,
    role: user.role,
  });

  return {
    token,
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      status: user.status,
      createdAt: user.createdAt,
      profile: user.profile
        ? {
            id: user.profile.id,
            baseCurrency: user.profile.baseCurrency,
            monthlyStatedIncome: user.profile.monthlyStatedIncome,
            savingsTargetPercentage: user.profile.savingsTargetPercentage,
            riskTolerance: user.profile.riskTolerance,
            notificationPreferences: user.profile.notificationPreferences,
          }
        : null,
    },
  };
};

/**
 * Request a 6-digit password reset code via Nodemailer.
 * Always returns a generic success response to avoid leaking account existence.
 */
const requestPasswordReset = async (email) => {
  const normalizedEmail = email.trim().toLowerCase();

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });

  if (!user || user.deletedAt || user.status !== 'ACTIVE') {
    return {
      sent: true,
      expiresInMinutes: RESET_OTP_EXPIRY_MINUTES,
    };
  }

  const otp = String(crypto.randomInt(100000, 1000000));
  const otpHash = await bcrypt.hash(otp, 10);
  const expiresAt = new Date(Date.now() + RESET_OTP_EXPIRY_MINUTES * 60 * 1000);

  await prisma.$transaction([
    prisma.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: new Date() },
    }),
    prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        otpHash,
        expiresAt,
      },
    }),
  ]);

  const emailResult = await sendPasswordResetEmail({
    to: user.email,
    otp,
    expiresMinutes: RESET_OTP_EXPIRY_MINUTES,
  });

  return {
    sent: true,
    expiresInMinutes: RESET_OTP_EXPIRY_MINUTES,
    ...(process.env.NODE_ENV !== 'production' && emailResult.previewUrl
      ? { previewUrl: emailResult.previewUrl }
      : {}),
  };
};

/**
 * Verify 6-digit OTP and reset the user's password.
 */
const resetPasswordWithOtp = async ({ email, otp, newPassword }) => {
  const normalizedEmail = email.trim().toLowerCase();
  const cleanOtp = String(otp).trim();

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });

  if (!user || user.deletedAt || user.status !== 'ACTIVE') {
    const error = new Error('Invalid or expired verification code');
    error.statusCode = 400;
    throw error;
  }

  const tokenRecord = await prisma.passwordResetToken.findFirst({
    where: {
      userId: user.id,
      usedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: 'desc' },
  });

  if (!tokenRecord) {
    const error = new Error('Verification code has expired or was not requested');
    error.statusCode = 400;
    throw error;
  }

  if (tokenRecord.attempts >= MAX_OTP_ATTEMPTS) {
    const error = new Error('Too many incorrect attempts. Please request a new reset code.');
    error.statusCode = 429;
    throw error;
  }

  const isOtpValid = await bcrypt.compare(cleanOtp, tokenRecord.otpHash);
  if (!isOtpValid) {
    await prisma.passwordResetToken.update({
      where: { id: tokenRecord.id },
      data: { attempts: { increment: 1 } },
    });
    const error = new Error('Invalid verification code');
    error.statusCode = 400;
    throw error;
  }

  const newPasswordHash = await bcrypt.hash(newPassword, SALT_ROUNDS);

  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: newPasswordHash },
    }),
    prisma.passwordResetToken.update({
      where: { id: tokenRecord.id },
      data: { usedAt: new Date() },
    }),
  ]);

  return { reset: true };
};

module.exports = {
  registerUser,
  loginUser,
  requestPasswordReset,
  resetPasswordWithOtp,
};
