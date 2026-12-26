const express = require('express');
const {
  register,
  login,
  logout,
  getMe,
  forgotPassword,
  resetPassword,
} = require('../controllers/authController');
const {
  validateRegisterInput,
  validateLoginInput,
  validateForgotPasswordInput,
  validateResetPasswordInput,
} = require('../middlewares/validateAuth');
const { authenticate } = require('../middlewares/authMiddleware');

const router = express.Router();

/**
 * @route   POST /api/v1/auth/register
 * @desc    Register a new user
 * @access  Public
 */
router.post('/register', validateRegisterInput, register);

/**
 * @route   POST /api/v1/auth/login
 * @desc    Authenticate user and get JWT token
 * @access  Public
 */
router.post('/login', validateLoginInput, login);

/**
 * @route   POST /api/v1/auth/forgot-password
 * @desc    Send 6-digit password reset code via email (Nodemailer)
 * @access  Public
 */
router.post('/forgot-password', validateForgotPasswordInput, forgotPassword);

/**
 * @route   POST /api/v1/auth/reset-password
 * @desc    Verify 6-digit code and set a new password
 * @access  Public
 */
router.post('/reset-password', validateResetPasswordInput, resetPassword);

/**
 * @route   POST /api/v1/auth/logout
 * @desc    User logout
 * @access  Protected
 */
router.post('/logout', authenticate, logout);

/**
 * @route   GET /api/v1/auth/me
 * @desc    Get currently authenticated user details
 * @access  Protected
 */
router.get('/me', authenticate, getMe);

module.exports = router;
