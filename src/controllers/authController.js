const {
  registerUser,
  loginUser,
  requestPasswordReset,
  resetPasswordWithOtp,
} = require('../services/authService');
const { successResponse } = require('../utils/response');

/**
 * Controller to handle user registration
 */
const register = async (req, res, next) => {
  try {
    const {
      email,
      password,
      baseCurrency,
      monthlyStatedIncome,
      savingsTargetPercentage,
      riskTolerance,
      notificationPreferences,
    } = req.body;

    const user = await registerUser({
      email,
      password,
      baseCurrency,
      monthlyStatedIncome,
      savingsTargetPercentage,
      riskTolerance,
      notificationPreferences,
    });

    return successResponse(res, {
      status: 201,
      message: 'User registered successfully',
      data: user,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Controller to handle user login
 */
const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    const result = await loginUser({ email, password });

    return successResponse(res, {
      status: 200,
      message: 'Login successful',
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Controller to handle user logout
 * For stateless JWT, this confirms session invalidation on the client side.
 */
const logout = async (req, res) => {
  return successResponse(res, {
    status: 200,
    message: 'Logged out successfully',
  });
};

/**
 * Controller to return the currently authenticated user
 */
const getMe = async (req, res) => {
  return successResponse(res, {
    status: 200,
    message: 'Authenticated user profile retrieved',
    data: req.user,
  });
};

/**
 * Controller to send password reset code via Nodemailer
 */
const forgotPassword = async (req, res, next) => {
  try {
    const { email } = req.body;
    const result = await requestPasswordReset(email);

    return successResponse(res, {
      status: 200,
      message: 'If an account with that email exists, a 6-digit verification code has been sent.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Controller to verify OTP and update password
 */
const resetPassword = async (req, res, next) => {
  try {
    const { email, otp, newPassword } = req.body;
    const result = await resetPasswordWithOtp({ email, otp, newPassword });

    return successResponse(res, {
      status: 200,
      message: 'Your password has been reset successfully. You can now sign in.',
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  register,
  login,
  logout,
  getMe,
  forgotPassword,
  resetPassword,
};
