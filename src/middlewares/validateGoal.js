const { errorResponse } = require('../utils/response');

/**
 * Validate goal analysis input (pre-save)
 */
const validateAnalysisInput = (req, res, next) => {
  const { title, targetAmount, targetDate, alreadySavedAmount } = req.body;
  const errors = [];

  if (!title || typeof title !== 'string' || !title.trim()) {
    errors.push('title is required');
  }

  if (targetAmount === undefined || isNaN(Number(targetAmount)) || Number(targetAmount) <= 0) {
    errors.push('targetAmount is required and must be greater than zero');
  }

  if (!targetDate) {
    errors.push('targetDate is required');
  } else {
    const d = new Date(targetDate);
    if (isNaN(d.getTime()) || d <= new Date()) {
      errors.push('targetDate must be a valid future date');
    }
  }

  if (alreadySavedAmount !== undefined) {
    const saved = Number(alreadySavedAmount);
    if (isNaN(saved) || saved < 0) {
      errors.push('alreadySavedAmount must be a non-negative number');
    } else if (targetAmount !== undefined && saved > Number(targetAmount)) {
      errors.push('alreadySavedAmount cannot exceed targetAmount');
    }
  }

  if (errors.length > 0) {
    return errorResponse(res, {
      status: 400,
      message: 'Validation failed',
      errors,
    });
  }

  next();
};

/**
 * Validate goal creation input
 */
const validateGoalInput = (req, res, next) => {
  const { name, title, targetAmount, targetDate, priority, initialContribution, alreadySavedAmount } = req.body;
  const errors = [];
  const goalTitle = name || title;

  if (!goalTitle || typeof goalTitle !== 'string' || !goalTitle.trim()) {
    errors.push('Goal name/title is required');
  }

  if (targetAmount === undefined || isNaN(Number(targetAmount)) || Number(targetAmount) <= 0) {
    errors.push('targetAmount is required and must be greater than zero');
  }

  if (!targetDate) {
    errors.push('targetDate is required (future date)');
  } else {
    const d = new Date(targetDate);
    if (isNaN(d.getTime()) || d <= new Date()) {
      errors.push('targetDate must be a valid future ISO-8601 date string');
    }
  }

  if (priority !== undefined && (isNaN(parseInt(priority, 10)) || parseInt(priority, 10) < 1)) {
    errors.push('priority must be a positive integer');
  }

  const saved = initialContribution !== undefined ? initialContribution : alreadySavedAmount;
  if (saved !== undefined) {
    const s = Number(saved);
    if (isNaN(s) || s < 0) {
      errors.push('Initial savings amount must be a non-negative number');
    } else if (targetAmount !== undefined && s > Number(targetAmount)) {
      errors.push('Initial savings amount cannot exceed targetAmount');
    }
  }

  if (errors.length > 0) {
    return errorResponse(res, {
      status: 400,
      message: 'Validation failed',
      errors,
    });
  }

  next();
};

/**
 * Validate goal contribution input
 */
const validateContributionInput = (req, res, next) => {
  const { amount, contributionType } = req.body;
  const errors = [];

  if (amount === undefined || isNaN(Number(amount)) || Number(amount) <= 0) {
    errors.push('amount is required and must be greater than zero');
  }

  const VALID_TYPES = ['ALLOCATION', 'TRANSACTION_LINKED', 'INTEREST', 'WITHDRAWAL'];
  if (contributionType && !VALID_TYPES.includes(contributionType.toUpperCase())) {
    errors.push(`contributionType must be one of: ${VALID_TYPES.join(', ')}`);
  }

  if (errors.length > 0) {
    return errorResponse(res, {
      status: 400,
      message: 'Validation failed',
      errors,
    });
  }

  next();
};

module.exports = {
  validateAnalysisInput,
  validateGoalInput,
  validateContributionInput,
};
