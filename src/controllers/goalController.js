const {
  analyzeSavingsGoal,
  createFinancialGoal,
  listUserGoals,
  getGoalDetails,
  recordGoalContribution,
  getGoalContributions,
  updateGoal,
  updateGoalCategoryPlan,
  regenerateGoalPlan,
  updateGoalStatus,
  deleteGoal,
} = require('../services/goalService');
const { successResponse } = require('../utils/response');

/**
 * Analyze financial history & calculate personalized savings plan (pre-creation)
 */
const analyzeGoal = async (req, res, next) => {
  try {
    const analysis = await analyzeSavingsGoal(req.user.id, req.body);
    return successResponse(res, {
      status: 200,
      message: 'Financial analysis and savings plan generated successfully',
      data: analysis,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Create and activate a new financial goal with its expenditure plan
 */
const addGoal = async (req, res, next) => {
  try {
    const goal = await createFinancialGoal(req.user.id, req.body);
    return successResponse(res, {
      status: 201,
      message: 'Savings goal created and activated successfully',
      data: goal,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * List all user financial goals with progress & summary
 */
const getGoals = async (req, res, next) => {
  try {
    const { status, accountId } = req.query;
    const result = await listUserGoals(req.user.id, { status, accountId });
    return successResponse(res, {
      status: 200,
      message: 'Financial goals retrieved successfully',
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get single goal details, tracking, expenditure plan & trajectory
 */
const getGoalById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const goal = await getGoalDetails(req.user.id, id);
    return successResponse(res, {
      status: 200,
      message: 'Goal details retrieved successfully',
      data: goal,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Record a contribution to a goal
 */
const addContribution = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await recordGoalContribution(req.user.id, id, req.body);
    return successResponse(res, {
      status: 201,
      message: 'Savings contribution recorded successfully',
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Get contribution history for a goal
 */
const getContributions = async (req, res, next) => {
  try {
    const { id } = req.params;
    const contributions = await getGoalContributions(req.user.id, id);
    return successResponse(res, {
      status: 200,
      message: 'Contribution history retrieved successfully',
      data: contributions,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Update goal parameters (title, target amount, target date, notes)
 */
const modifyGoal = async (req, res, next) => {
  try {
    const { id } = req.params;
    const updated = await updateGoal(req.user.id, id, req.body);
    return successResponse(res, {
      status: 200,
      message: 'Goal updated successfully',
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Update / customize category expenditure plan
 */
const modifyGoalPlan = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { plans } = req.body;
    const updated = await updateGoalCategoryPlan(req.user.id, id, plans || req.body);
    return successResponse(res, {
      status: 200,
      message: 'Expenditure plan updated successfully',
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Regenerate plan recommendations from current financial transactions
 */
const regeneratePlan = async (req, res, next) => {
  try {
    const { id } = req.params;
    const refreshed = await regenerateGoalPlan(req.user.id, id);
    return successResponse(res, {
      status: 200,
      message: 'Personalized plan regenerated successfully',
      data: refreshed,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Pause, resume, or cancel a goal
 */
const modifyGoalStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    const updated = await updateGoalStatus(req.user.id, id, status);
    return successResponse(res, {
      status: 200,
      message: `Goal status updated to ${updated.status}`,
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Delete a goal
 */
const removeGoal = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await deleteGoal(req.user.id, id);
    return successResponse(res, {
      status: 200,
      message: 'Goal removed successfully',
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  analyzeGoal,
  addGoal,
  getGoals,
  getGoalById,
  addContribution,
  getContributions,
  modifyGoal,
  modifyGoalPlan,
  regeneratePlan,
  modifyGoalStatus,
  removeGoal,
};
