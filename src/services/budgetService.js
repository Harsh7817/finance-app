const prisma = require('../config/prisma');

/**
 * Service to manage Category-Based Budgets, Tracking, Alert Triggers, and Historical Budget Analytics.
 * Calculations are strictly deterministic and resilient against race conditions and duplicates.
 */

/**
 * Compute monthly budget period start & end dates given a target year and month (1-indexed),
 * or default to the current calendar month.
 */
const getMonthPeriodDates = (year, month) => {
  const now = new Date();
  const targetYear = year !== undefined && !isNaN(parseInt(year, 10)) ? parseInt(year, 10) : now.getUTCFullYear();
  const targetMonth = month !== undefined && !isNaN(parseInt(month, 10)) ? parseInt(month, 10) - 1 : now.getUTCMonth();

  const periodStart = new Date(Date.UTC(targetYear, targetMonth, 1, 0, 0, 0, 0));
  const periodEnd = new Date(Date.UTC(targetYear, targetMonth + 1, 0, 23, 59, 59, 999));
  return { periodStart, periodEnd, year: targetYear, month: targetMonth + 1 };
};

/**
 * 1. Create or Batch Upsert Monthly Category-Based Budgets
 * Supports single or multi-category budget submissions.
 * Prevents duplicates for the same user, category, and month.
 */
const setMonthlyBudgets = async (userId, data) => {
  const { year, month, budgets, warningThresholdPct = 80, accountId = null } = data;
  const { periodStart, periodEnd } = getMonthPeriodDates(year, month);

  // budgets is an array: [{ categoryId, limitAmount, name }]
  // or a single item object { categoryId, limitAmount, name }
  const budgetItems = Array.isArray(budgets) ? budgets : [data];

  if (budgetItems.length === 0) {
    const error = new Error('No budget items provided');
    error.statusCode = 400;
    throw error;
  }

  const results = [];

  for (const item of budgetItems) {
    const { categoryId, limitAmount, name } = item;
    const numLimit = Number(limitAmount);

    if (isNaN(numLimit) || numLimit <= 0) {
      const error = new Error(`Budget amount for category must be a positive number`);
      error.statusCode = 400;
      throw error;
    }

    let category = null;
    if (categoryId) {
      category = await prisma.category.findFirst({
        where: {
          id: categoryId,
          OR: [{ userId: null }, { userId }],
          isActive: true,
        },
      });

      if (!category) {
        const error = new Error(`Category not found: ${categoryId}`);
        error.statusCode = 404;
        throw error;
      }

      if (category.categoryType !== 'EXPENSE') {
        const error = new Error(`Category "${category.name}" is not an expense category.`);
        error.statusCode = 400;
        throw error;
      }
    }

    const budgetName = name && name.trim() ? name.trim() : (category ? `${category.name} Budget` : 'Overall Budget');
    const threshold = Math.min(100, Math.max(1, parseInt(warningThresholdPct, 10) || 80));

    // Upsert budget for (userId, accountId, categoryId, periodStart, periodEnd)
    const existing = await prisma.budget.findFirst({
      where: {
        userId,
        accountId: accountId || null,
        categoryId: categoryId || null,
        periodStart,
        periodEnd,
      },
    });

    let savedBudget;
    if (existing) {
      savedBudget = await prisma.budget.update({
        where: { id: existing.id },
        data: {
          name: budgetName,
          limitAmount: numLimit,
          warningThresholdPct: threshold,
          status: 'ACTIVE',
          updatedAt: new Date(),
        },
        include: {
          category: { select: { id: true, name: true, colorHex: true, icon: true, categoryType: true } },
        },
      });
    } else {
      savedBudget = await prisma.budget.create({
        data: {
          userId,
          accountId: accountId || null,
          name: budgetName,
          categoryId: categoryId || null,
          limitAmount: numLimit,
          periodType: 'MONTHLY',
          periodStart,
          periodEnd,
          warningThresholdPct: threshold,
          status: 'ACTIVE',
        },
        include: {
          category: { select: { id: true, name: true, colorHex: true, icon: true, categoryType: true } },
        },
      });
    }

    results.push(savedBudget);
  }

  // Trigger alert check for updated budgets in background
  checkBudgetAlerts(userId, { periodStart, periodEnd }).catch((err) =>
    console.error('[BudgetAlerts] Background evaluation error:', err)
  );

  return results.length === 1 ? results[0] : results;
};

/**
 * 2. Calculate Expenditure for a Category/Period
 * Excludes income and internal transfers.
 */
const calculateBudgetSpending = async (userId, budget, accountId = null) => {
  const where = {
    userId,
    deletedAt: null,
    status: { in: ['POSTED', 'RECONCILED'] },
    type: { in: ['DEBIT', 'FEE'] },
    transactionAt: {
      gte: budget.periodStart,
      lte: budget.periodEnd,
    },
  };

  if (budget.categoryId) {
    where.categoryId = budget.categoryId;
  }
  if (accountId) {
    where.accountId = accountId;
  }

  const result = await prisma.transaction.aggregate({
    where,
    _sum: { amount: true },
    _count: { id: true },
  });

  const actualExpenditure = Number(result._sum.amount || 0);
  const limit = Number(budget.limitAmount);
  const remainingBudget = Number((limit - actualExpenditure).toFixed(2));
  const utilizationPct = limit > 0 ? Number(((actualExpenditure / limit) * 100).toFixed(2)) : 0;

  // Status computation according to spec:
  // On track: below 70%
  // Approaching limit: 70% to below 90%
  // Near limit: 90% to 100%
  // Over budget: above 100%
  let statusBadge = 'ON_TRACK';
  let alertStatus = 'NORMAL';

  if (utilizationPct > 100) {
    statusBadge = 'OVER_BUDGET';
    alertStatus = 'EXCEEDED';
  } else if (utilizationPct >= 90) {
    statusBadge = 'NEAR_LIMIT';
    alertStatus = utilizationPct >= budget.warningThresholdPct ? 'APPROACHING_LIMIT' : 'NORMAL';
  } else if (utilizationPct >= 70) {
    statusBadge = 'APPROACHING_LIMIT';
    alertStatus = utilizationPct >= budget.warningThresholdPct ? 'APPROACHING_LIMIT' : 'NORMAL';
  }

  return {
    actualExpenditure: Number(actualExpenditure.toFixed(2)),
    remainingBudget,
    utilizationPercentage: utilizationPct,
    transactionCount: result._count.id,
    statusBadge,
    alertStatus,
    isOverspent: actualExpenditure > limit,
    overspentAmount: actualExpenditure > limit ? Number((actualExpenditure - limit).toFixed(2)) : 0,
  };
};

/**
 * 3. Budget Dashboard & Tracking
 * Retrieves category-wise budget cards, overall summary, remaining budget,
 * and tracks uncategorized expenditure separately with a warning indicator.
 */
const getBudgetDashboard = async (userId, options = {}) => {
  const { year, month, accountId } = options;
  const { periodStart, periodEnd, year: targetYear, month: targetMonth } = getMonthPeriodDates(year, month);

  // 1. Fetch active budgets for this user, period, and account
  const budgetWhere = {
    userId,
    periodStart,
    periodEnd,
    status: 'ACTIVE',
  };
  if (accountId) {
    budgetWhere.accountId = accountId;
  } else {
    budgetWhere.accountId = null;
  }

  const budgets = await prisma.budget.findMany({
    where: budgetWhere,
    include: {
      category: {
        select: { id: true, name: true, colorHex: true, icon: true, categoryType: true },
      },
    },
    orderBy: { createdAt: 'asc' },
  });

  let totalBudget = 0;
  let totalEligibleExpenditure = 0;

  const categoryBudgets = await Promise.all(
    budgets.map(async (b) => {
      const stats = await calculateBudgetSpending(userId, b, accountId);
      totalBudget += Number(b.limitAmount);
      totalEligibleExpenditure += stats.actualExpenditure;

      return {
        id: b.id,
        name: b.name,
        periodType: b.periodType,
        periodStart: b.periodStart.toISOString().split('T')[0],
        periodEnd: b.periodEnd.toISOString().split('T')[0],
        limitAmount: Number(b.limitAmount),
        warningThresholdPct: b.warningThresholdPct,
        status: b.status,
        category: b.category,
        tracking: stats,
      };
    })
  );

  const remainingTotal = Number((totalBudget - totalEligibleExpenditure).toFixed(2));
  const totalUtilizationPct = totalBudget > 0 ? Number(((totalEligibleExpenditure / totalBudget) * 100).toFixed(2)) : 0;

  // 2. Compute Uncategorized Expenditure for the same period
  // Needs review transactions or Miscellaneous Expense
  const uncategorizedWhere = {
    userId,
    deletedAt: null,
    status: { in: ['POSTED', 'RECONCILED'] },
    type: { in: ['DEBIT', 'FEE'] },
    transactionAt: {
      gte: periodStart,
      lte: periodEnd,
    },
    OR: [
      { categorizationStatus: 'NEEDS_REVIEW' },
      { categorizationSource: 'UNCATEGORIZED' },
      {
        category: { name: 'Miscellaneous Expense' },
        isUserVerified: false,
        categorizationStatus: { not: 'MANUALLY_CATEGORIZED' },
      },
    ],
  };
  if (accountId) {
    uncategorizedWhere.accountId = accountId;
  }

  const uncategorizedResult = await prisma.transaction.aggregate({
    where: uncategorizedWhere,
    _sum: { amount: true },
    _count: { id: true },
  });

  const uncategorizedAmount = Number(uncategorizedResult._sum.amount || 0);
  const uncategorizedCount = uncategorizedResult._count.id;

  return {
    period: {
      year: targetYear,
      month: targetMonth,
      startDate: periodStart.toISOString().split('T')[0],
      endDate: periodEnd.toISOString().split('T')[0],
    },
    summary: {
      totalBudget: Number(totalBudget.toFixed(2)),
      totalSpent: Number(totalEligibleExpenditure.toFixed(2)),
      remainingBudget: remainingTotal,
      budgetUtilization: totalUtilizationPct,
      budgetedCategoriesCount: categoryBudgets.length,
      isOverspent: totalEligibleExpenditure > totalBudget && totalBudget > 0,
    },
    uncategorized: {
      amount: Number(uncategorizedAmount.toFixed(2)),
      count: uncategorizedCount,
      hasWarning: uncategorizedAmount > 0,
      warningMessage:
        uncategorizedAmount > 0
          ? `₹${uncategorizedAmount.toLocaleString('en-IN')} in expenses is uncategorized and not included in category budgets.`
          : null,
    },
    categoryBudgets,
  };
};

/**
 * 4. Check Budget Alerts & Generate Idempotent Notifications
 * Evaluates thresholds:
 *   - >= warningThresholdPct (default 80%): BUDGET_WARNING
 *   - > 100%: BUDGET_BREACH
 * Idempotency: Prevents duplicate notifications for same user + budget + month + threshold.
 */
const checkBudgetAlerts = async (userId, dateRange = null) => {
  const { periodStart, periodEnd } = dateRange || getMonthPeriodDates();

  const budgets = await prisma.budget.findMany({
    where: {
      userId,
      periodStart,
      periodEnd,
      status: 'ACTIVE',
    },
    include: {
      category: { select: { id: true, name: true } },
    },
  });

  const alerts = [];

  for (const b of budgets) {
    const stats = await calculateBudgetSpending(userId, b, b.accountId);
    const { utilizationPercentage, actualExpenditure, isOverspent, overspentAmount } = stats;

    const threshold80Crossed = utilizationPercentage >= b.warningThresholdPct && utilizationPercentage <= 100;
    const threshold100Crossed = isOverspent; // strictly > 100%

    // Evaluate 80% Warning
    if (threshold80Crossed) {
      const notifKey = `budget_warning_${b.id}_${periodStart.toISOString().split('T')[0]}_80`;
      const title = `Budget Alert: ${b.category?.name || b.name}`;
      const message = `You've spent ₹${actualExpenditure.toLocaleString('en-IN')} of your ₹${Number(b.limitAmount).toLocaleString('en-IN')} ${b.category?.name || ''} monthly budget. You're approaching your limit.`;

      const existing = await prisma.notification.findFirst({
        where: {
          userId,
          notificationType: 'BUDGET_WARNING',
          payload: {
            path: ['dedupKey'],
            equals: notifKey,
          },
        },
      });

      if (!existing) {
        const notif = await prisma.notification.create({
          data: {
            userId,
            accountId: b.accountId || null,
            notificationType: 'BUDGET_WARNING',
            title,
            message,
            payload: {
              dedupKey: notifKey,
              budgetId: b.id,
              accountId: b.accountId || null,
              categoryId: b.categoryId,
              categoryName: b.category?.name || b.name,
              budgetAmount: Number(b.limitAmount),
              spentAmount: actualExpenditure,
              utilizationPercentage,
              budgetPeriodStart: periodStart.toISOString(),
              budgetPeriodEnd: periodEnd.toISOString(),
              threshold: b.warningThresholdPct,
            },
          },
        });
        alerts.push(notif);
      }
    }

    // Evaluate 100% Exceeded
    if (threshold100Crossed) {
      const notifKey = `budget_exceeded_${b.id}_${periodStart.toISOString().split('T')[0]}_100`;
      const title = `Budget Exceeded: ${b.category?.name || b.name}`;
      const message = `You've spent ₹${actualExpenditure.toLocaleString('en-IN')} against your ₹${Number(b.limitAmount).toLocaleString('en-IN')} ${b.category?.name || ''} budget. You've exceeded your budget by ₹${overspentAmount.toLocaleString('en-IN')}.`;

      const existing = await prisma.notification.findFirst({
        where: {
          userId,
          notificationType: 'BUDGET_BREACH',
          payload: {
            path: ['dedupKey'],
            equals: notifKey,
          },
        },
      });

      if (!existing) {
        const notif = await prisma.notification.create({
          data: {
            userId,
            accountId: b.accountId || null,
            notificationType: 'BUDGET_BREACH',
            title,
            message,
            payload: {
              dedupKey: notifKey,
              budgetId: b.id,
              accountId: b.accountId || null,
              categoryId: b.categoryId,
              categoryName: b.category?.name || b.name,
              budgetAmount: Number(b.limitAmount),
              spentAmount: actualExpenditure,
              exceededAmount: overspentAmount,
              utilizationPercentage,
              budgetPeriodStart: periodStart.toISOString(),
              budgetPeriodEnd: periodEnd.toISOString(),
              threshold: 100,
            },
          },
        });
        alerts.push(notif);
      }
    }
  }

  return alerts;
};

/**
 * 5. Update an Existing Budget
 */
const updateBudget = async (userId, budgetId, updateData) => {
  const budget = await prisma.budget.findFirst({
    where: { id: budgetId, userId },
  });

  if (!budget) {
    const error = new Error('Budget not found');
    error.statusCode = 404;
    throw error;
  }

  const dataToUpdate = { updatedAt: new Date() };
  if (updateData.name !== undefined) dataToUpdate.name = updateData.name.trim();
  if (updateData.limitAmount !== undefined) {
    const amt = Number(updateData.limitAmount);
    if (isNaN(amt) || amt <= 0) {
      const error = new Error('limitAmount must be greater than zero');
      error.statusCode = 400;
      throw error;
    }
    dataToUpdate.limitAmount = amt;
  }
  if (updateData.warningThresholdPct !== undefined) {
    dataToUpdate.warningThresholdPct = Math.min(100, Math.max(1, parseInt(updateData.warningThresholdPct, 10)));
  }

  const updated = await prisma.budget.update({
    where: { id: budgetId },
    data: dataToUpdate,
    include: {
      category: { select: { id: true, name: true, colorHex: true, icon: true } },
    },
  });

  // Re-evaluate alert conditions after budget change
  checkBudgetAlerts(userId, { periodStart: budget.periodStart, periodEnd: budget.periodEnd }).catch((err) =>
    console.error('[BudgetAlerts] Re-evaluation error on update:', err)
  );

  return updated;
};

/**
 * 6. Delete Budget for a Category
 */
const deleteBudget = async (userId, budgetId) => {
  const budget = await prisma.budget.findFirst({
    where: { id: budgetId, userId },
  });

  if (!budget) {
    const error = new Error('Budget not found');
    error.statusCode = 404;
    throw error;
  }

  await prisma.budget.delete({
    where: { id: budgetId },
  });

  return { id: budgetId, deleted: true };
};

/**
 * 7. Retrieve Historical Budget Periods
 */
const getBudgetHistory = async (userId) => {
  const budgets = await prisma.budget.findMany({
    where: { userId },
    select: {
      periodStart: true,
      periodEnd: true,
    },
    distinct: ['periodStart', 'periodEnd'],
    orderBy: { periodStart: 'desc' },
  });

  return budgets.map((b) => ({
    startDate: b.periodStart.toISOString().split('T')[0],
    endDate: b.periodEnd.toISOString().split('T')[0],
    year: b.periodStart.getUTCFullYear(),
    month: b.periodStart.getUTCMonth() + 1,
  }));
};

module.exports = {
  getMonthPeriodDates,
  setMonthlyBudgets,
  createBudget: setMonthlyBudgets, // backward compatible
  getBudgetDashboard,
  getBudgetTracking: getBudgetDashboard, // backward compatible
  calculateBudgetSpending,
  checkBudgetAlerts,
  updateBudget,
  deleteBudget,
  getBudgetHistory,
};
