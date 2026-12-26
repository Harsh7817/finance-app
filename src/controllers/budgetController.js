const {
  setMonthlyBudgets,
  getBudgetDashboard,
  checkBudgetAlerts,
  updateBudget,
  deleteBudget,
  getBudgetHistory,
} = require('../services/budgetService');
const { successResponse } = require('../utils/response');

/**
 * Controller to create or batch-set monthly category budgets
 */
const addBudget = async (req, res, next) => {
  try {
    const budget = await setMonthlyBudgets(req.user.id, req.body);
    return successResponse(res, {
      status: 201,
      message: 'Budget saved successfully',
      data: budget,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Controller to retrieve budget dashboard for a specific month/period
 */
const listBudgets = async (req, res, next) => {
  try {
    const { year, month, accountId } = req.query;
    const dashboard = await getBudgetDashboard(req.user.id, { year, month, accountId });
    return successResponse(res, {
      status: 200,
      message: 'Budget dashboard retrieved successfully',
      data: dashboard,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Controller to get summary (alias for dashboard)
 */
const getSummary = async (req, res, next) => {
  try {
    const { year, month, accountId } = req.query;
    const dashboard = await getBudgetDashboard(req.user.id, { year, month, accountId });
    return successResponse(res, {
      status: 200,
      message: 'Budget summary retrieved',
      data: dashboard,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Controller to check budget limits and trigger notifications
 */
const getAlerts = async (req, res, next) => {
  try {
    const alerts = await checkBudgetAlerts(req.user.id);
    return successResponse(res, {
      status: 200,
      message: 'Budget alerts evaluated',
      data: alerts,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Controller to get historical budget periods
 */
const getHistory = async (req, res, next) => {
  try {
    const history = await getBudgetHistory(req.user.id);
    return successResponse(res, {
      status: 200,
      message: 'Budget history retrieved',
      data: history,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Controller to update an existing budget
 */
const modifyBudget = async (req, res, next) => {
  try {
    const { id } = req.params;
    const updated = await updateBudget(req.user.id, id, req.body);
    return successResponse(res, {
      status: 200,
      message: 'Budget updated successfully',
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Controller to delete a budget
 */
const removeBudget = async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await deleteBudget(req.user.id, id);
    return successResponse(res, {
      status: 200,
      message: 'Budget deleted successfully',
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  addBudget,
  listBudgets,
  getSummary,
  getAlerts,
  getHistory,
  modifyBudget,
  removeBudget,
};
