const prisma = require('../config/prisma');

/**
 * Service to manage Financial Goals, Contributions, Historical Analysis,
 * Personalized Expenditure Planning, Progress Monitoring, and Goal Notifications.
 *
 * Calculations are strictly deterministic (no external AI).
 * Projected savings and actual contributions are maintained separately.
 */

// Essential category keywords for deterministic classification
const ESSENTIAL_CATEGORY_KEYWORDS = [
  'grocer',
  'bill',
  'utilit',
  'health',
  'wellness',
  'medic',
  'transport',
  'fuel',
  'educat',
  'rent',
  'insurance',
  'tax',
];

/**
 * Helper to determine whether a category name represents essential spending
 */
const isCategoryEssential = (categoryName) => {
  if (!categoryName) return false;
  const nameLower = categoryName.toLowerCase();
  return ESSENTIAL_CATEGORY_KEYWORDS.some((kw) => nameLower.includes(kw));
};

/**
 * Calculate precise months, weeks, and days remaining between two dates
 */
const calculateTimeHorizon = (fromDate, toDate) => {
  const from = new Date(fromDate);
  const to = new Date(toDate);

  const diffMs = to.getTime() - from.getTime();
  const remainingDays = Math.max(1, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
  const remainingWeeks = Math.max(1, Math.ceil(remainingDays / 7));

  let months = (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());
  if (to.getUTCDate() > from.getUTCDate()) {
    months += 1;
  }
  const remainingMonths = Math.max(1, months);

  return { remainingDays, remainingWeeks, remainingMonths };
};

/**
 * 1. Financial History Analysis & Personalized Plan Generation (Pre-save)
 * Analyzes historical transactions, computes surplus, assesses feasibility,
 * and generates a category-wise expenditure plan.
 */
const analyzeSavingsGoal = async (userId, data) => {
  const {
    title,
    targetAmount,
    targetDate,
    alreadySavedAmount = 0,
    description = '',
  } = data;

  const targetAmt = Number(targetAmount);
  const alreadySaved = Math.max(0, Number(alreadySavedAmount) || 0);
  const targetD = new Date(targetDate);
  const now = new Date();

  if (isNaN(targetAmt) || targetAmt <= 0) {
    const error = new Error('targetAmount must be a valid number greater than zero');
    error.statusCode = 400;
    throw error;
  }

  if (isNaN(targetD.getTime()) || targetD <= now) {
    const error = new Error('targetDate must be a valid future date');
    error.statusCode = 400;
    throw error;
  }

  if (alreadySaved > targetAmt) {
    const error = new Error('alreadySavedAmount cannot exceed targetAmount');
    error.statusCode = 400;
    throw error;
  }

  const remainingTarget = Math.max(0, Number((targetAmt - alreadySaved).toFixed(2)));
  const { remainingDays, remainingWeeks, remainingMonths } = calculateTimeHorizon(now, targetD);

  const requiredMonthlySavings = Number((remainingTarget / remainingMonths).toFixed(2));
  const requiredWeeklySavings = Number((remainingTarget / remainingWeeks).toFixed(2));
  const requiredDailySavings = Number((remainingTarget / remainingDays).toFixed(2));

  // --- 1.1 Historical Transaction Analysis (past 6 months) ---
  const sixMonthsAgo = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 6, 1));

  const txWhere = {
    userId,
    deletedAt: null,
    status: { in: ['POSTED', 'RECONCILED'] },
    transactionAt: { gte: sixMonthsAgo, lte: now },
  };
  if (data.accountId) {
    txWhere.accountId = data.accountId;
  }

  const transactions = await prisma.transaction.findMany({
    where: txWhere,
    include: {
      category: {
        select: { id: true, name: true, categoryType: true, icon: true, colorHex: true },
      },
    },
    orderBy: { transactionAt: 'asc' },
  });

  // Aggregate monthly income and expenses across distinct months
  const monthlyData = new Map(); // key: 'YYYY-MM' -> { income: 0, expense: 0 }
  const categorySpendingMap = new Map(); // key: categoryId -> { id, name, icon, colorHex, total: 0 }

  for (const tx of transactions) {
    // Skip transfers
    if (tx.type === 'TRANSFER' || tx.category?.categoryType === 'TRANSFER') {
      continue;
    }

    const amt = Number(tx.amount);
    const monthKey = tx.transactionAt.toISOString().slice(0, 7); // 'YYYY-MM'

    if (!monthlyData.has(monthKey)) {
      monthlyData.set(monthKey, { income: 0, expense: 0 });
    }
    const mEntry = monthlyData.get(monthKey);

    if (tx.type === 'CREDIT' || tx.type === 'REFUND' || tx.category?.categoryType === 'INCOME') {
      mEntry.income += amt;
    } else if (tx.type === 'DEBIT' || tx.type === 'FEE' || tx.category?.categoryType === 'EXPENSE') {
      mEntry.expense += amt;

      const catId = tx.category?.id || 'uncategorized';
      if (!categorySpendingMap.has(catId)) {
        categorySpendingMap.set(catId, {
          id: catId,
          name: tx.category?.name || 'Uncategorized',
          icon: tx.category?.icon || 'tag',
          colorHex: tx.category?.colorHex || '#64748B',
          total: 0,
        });
      }
      categorySpendingMap.get(catId).total += amt;
    }
  }

  const distinctMonthsCount = Math.max(1, monthlyData.size);
  let totalIncome = 0;
  let totalExpense = 0;
  let highestExpenseMonth = { month: null, amount: 0 };
  let lowestExpenseMonth = { month: null, amount: Infinity };

  monthlyData.forEach((val, month) => {
    totalIncome += val.income;
    totalExpense += val.expense;
    if (val.expense > highestExpenseMonth.amount) {
      highestExpenseMonth = { month, amount: val.expense };
    }
    if (val.expense < lowestExpenseMonth.amount && val.expense > 0) {
      lowestExpenseMonth = { month, amount: val.expense };
    }
  });

  if (lowestExpenseMonth.amount === Infinity) {
    lowestExpenseMonth = { month: null, amount: 0 };
  }

  // Fallback to user stated income if transaction history is limited
  const userProfile = await prisma.userProfile.findUnique({
    where: { userId },
  });

  const statedIncome = Number(userProfile?.monthlyStatedIncome || 0);
  const isLimitedData = distinctMonthsCount < 2 || transactions.length < 5;

  let avgMonthlyIncome = Number((totalIncome / distinctMonthsCount).toFixed(2));
  if (avgMonthlyIncome === 0 && statedIncome > 0) {
    avgMonthlyIncome = statedIncome;
  }
  const avgMonthlyExpenses = Number((totalExpense / distinctMonthsCount).toFixed(2));
  const avgMonthlySurplus = Number((avgMonthlyIncome - avgMonthlyExpenses).toFixed(2));

  // --- 1.2 Account for Existing Commitments ---
  // Active other savings goals
  const activeOtherGoals = await prisma.financialGoal.findMany({
    where: {
      userId,
      status: 'IN_PROGRESS',
    },
    select: { id: true, name: true, monthlyTargetContribution: true },
  });

  const otherGoalsMonthlyCommitment = activeOtherGoals.reduce(
    (sum, g) => sum + Number(g.monthlyTargetContribution || 0),
    0
  );

  // Available surplus after other goal commitments
  const netAvailableSurplus = Math.max(
    0,
    Number((avgMonthlySurplus - otherGoalsMonthlyCommitment).toFixed(2))
  );

  // --- 1.3 Feasibility Assessment & Category Plan Generation ---
  // Fetch all active expense categories so even unspent categories can be budgeted if helpful
  const allCategories = await prisma.category.findMany({
    where: {
      categoryType: 'EXPENSE',
      isActive: true,
      OR: [{ userId }, { userId: null }],
    },
  });

  // Calculate category averages
  const categoryPlanItems = [];
  let totalDiscretionaryAverage = 0;

  for (const cat of allCategories) {
    const isEssential = isCategoryEssential(cat.name);
    const spentObj = categorySpendingMap.get(cat.id);
    const historicalTotal = spentObj ? spentObj.total : 0;
    const historicalAverage = Number((historicalTotal / distinctMonthsCount).toFixed(2));

    if (!isEssential) {
      totalDiscretionaryAverage += historicalAverage;
    }

    categoryPlanItems.push({
      categoryId: cat.id,
      categoryName: cat.name,
      categoryIcon: cat.icon || 'tag',
      categoryColor: cat.colorHex || '#3B82F6',
      isEssential,
      historicalAverage,
      recommendedAmount: historicalAverage, // initialized, adjusted below
      adjustmentAmount: 0,
      adjustmentPercentage: 0,
    });
  }

  // Required additional savings needed beyond current uncommitted surplus
  const savingsGap = Math.max(0, Number((requiredMonthlySavings - netAvailableSurplus).toFixed(2)));

  // Maximum prudent reduction rate on discretionary expenses (35%)
  const maxPrudentDiscretionaryCut = Number((totalDiscretionaryAverage * 0.35).toFixed(2));

  let feasibility = 'ACHIEVABLE';
  let feasibilityExplanation = '';
  let projectedAchievableDate = null;
  let achievableTargetAmountAtDeadline = targetAmt;

  if (requiredMonthlySavings <= netAvailableSurplus) {
    feasibility = 'ACHIEVABLE';
    feasibilityExplanation = `Your estimated monthly available savings of ₹${netAvailableSurplus.toLocaleString('en-IN')} is sufficient to achieve your goal comfortably by ${targetD.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}.`;
  } else if (savingsGap <= maxPrudentDiscretionaryCut) {
    feasibility = 'STRETCH_ACHIEVABLE';
    feasibilityExplanation = `Achievable by making sensible spending adjustments in discretionary categories like Shopping, Entertainment, and Dining.`;
  } else {
    feasibility = 'UNREALISTIC';
    const maxRealisticMonthlySavings = Math.max(200, netAvailableSurplus + maxPrudentDiscretionaryCut);
    const neededMonths = Math.ceil(remainingTarget / maxRealisticMonthlySavings);
    const projDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + neededMonths, now.getUTCDate()));
    projectedAchievableDate = projDate.toISOString().split('T')[0];
    achievableTargetAmountAtDeadline = Number((alreadySaved + (maxRealisticMonthlySavings * remainingMonths)).toFixed(2));

    feasibilityExplanation = `The required monthly savings of ₹${requiredMonthlySavings.toLocaleString('en-IN')} exceeds your estimated realistic capacity. At a sustainable savings rate of ₹${Math.round(maxRealisticMonthlySavings).toLocaleString('en-IN')}/month, you can reach this target by ${projDate.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}, or accumulate ~₹${Math.round(achievableTargetAmountAtDeadline).toLocaleString('en-IN')} by your current deadline.`;
  }

  // Proportionally allocate reductions across discretionary categories
  if (savingsGap > 0 && totalDiscretionaryAverage > 0) {
    let remainingToCut = savingsGap;

    categoryPlanItems.forEach((item) => {
      if (!item.isEssential && item.historicalAverage > 0) {
        // Discretionary weight
        const weight = item.historicalAverage / totalDiscretionaryAverage;
        // Allocate cut up to 35% of category average
        const proposedCut = Math.min(
          Number((item.historicalAverage * 0.35).toFixed(2)),
          Number((savingsGap * weight).toFixed(2))
        );
        const actualCut = Math.min(remainingToCut, proposedCut);

        item.adjustmentAmount = Number(actualCut.toFixed(2));
        item.recommendedAmount = Math.max(0, Number((item.historicalAverage - actualCut).toFixed(2)));
        item.adjustmentPercentage = item.historicalAverage > 0
          ? Number(((item.adjustmentAmount / item.historicalAverage) * 100).toFixed(1))
          : 0;

        remainingToCut = Math.max(0, Number((remainingToCut - actualCut).toFixed(2)));
      }
    });
  }

  // Sort categories: Discretionary with cuts first, then active spending, then essentials
  categoryPlanItems.sort((a, b) => {
    if (b.adjustmentAmount !== a.adjustmentAmount) {
      return b.adjustmentAmount - a.adjustmentAmount;
    }
    return b.historicalAverage - a.historicalAverage;
  });

  const totalPlannedSavingsFromCuts = categoryPlanItems.reduce((s, i) => s + i.adjustmentAmount, 0);
  const recommendedMonthlyContribution = requiredMonthlySavings;
  const projectedTotalAccumulated = Number((alreadySaved + (recommendedMonthlyContribution * remainingMonths)).toFixed(2));

  return {
    goalParameters: {
      title: title.trim(),
      targetAmount: targetAmt,
      alreadySavedAmount: alreadySaved,
      remainingAmount: remainingTarget,
      targetDate: targetD.toISOString().split('T')[0],
      description: description ? description.trim() : null,
      remainingDays,
      remainingWeeks,
      remainingMonths,
    },
    financialSnapshot: {
      avgMonthlyIncome,
      avgMonthlyExpenses,
      avgMonthlySurplus,
      otherGoalsMonthlyCommitment,
      netAvailableSurplus,
      isLimitedData,
      highestExpenseMonth,
      lowestExpenseMonth,
      analyzedMonthsCount: distinctMonthsCount,
      dataNotice: isLimitedData
        ? 'Note: This plan is based on limited transaction history. Recommendations will become more accurate as more transactions are recorded.'
        : null,
    },
    savingsPlan: {
      requiredMonthlySavings,
      requiredWeeklySavings,
      requiredDailySavings,
      recommendedMonthlyContribution,
      projectedTotalAccumulated,
      feasibility,
      feasibilityExplanation,
      projectedAchievableDate,
      achievableTargetAmountAtDeadline,
    },
    expenditurePlan: {
      totalDiscretionaryAverage: Number(totalDiscretionaryAverage.toFixed(2)),
      totalPlannedSavingsFromCuts: Number(totalPlannedSavingsFromCuts.toFixed(2)),
      categories: categoryPlanItems,
    },
  };
};

/**
 * 2. Goal Creation & Activation
 * Confirms goal, persists expenditure plan, and emits activation notification.
 */
const createFinancialGoal = async (userId, data) => {
  const {
    name,
    title,
    targetAmount,
    targetDate,
    alreadySavedAmount = 0,
    initialContribution = 0,
    priority = 1,
    notes,
    description,
    categoryPlans = [],
    analysisSnapshot = {},
  } = data;

  const goalName = (name || title || '').trim();
  const targetAmt = Number(targetAmount);
  const startSaved = Math.max(0, Number(alreadySavedAmount || initialContribution) || 0);
  const targetD = new Date(targetDate);
  const now = new Date();

  if (!goalName) {
    const error = new Error('Goal name / title is required');
    error.statusCode = 400;
    throw error;
  }

  if (isNaN(targetAmt) || targetAmt <= 0) {
    const error = new Error('targetAmount must be greater than zero');
    error.statusCode = 400;
    throw error;
  }

  if (isNaN(targetD.getTime()) || targetD <= now) {
    const error = new Error('targetDate must be a valid future date');
    error.statusCode = 400;
    throw error;
  }

  const { remainingMonths } = calculateTimeHorizon(now, targetD);
  const remainingTarget = Math.max(0, targetAmt - startSaved);
  const monthlyContribution = Number((remainingTarget / remainingMonths).toFixed(2));
  const isImmediatelyAchieved = startSaved >= targetAmt;

  return await prisma.$transaction(async (tx) => {
    // Create goal
    const goal = await tx.financialGoal.create({
      data: {
        userId,
        name: goalName,
        targetAmount: targetAmt,
        cachedCurrentAmount: startSaved,
        targetDate: targetD,
        monthlyTargetContribution: monthlyContribution,
        priority: parseInt(priority, 10) || 1,
        status: isImmediatelyAchieved ? 'ACHIEVED' : 'IN_PROGRESS',
        achievedAt: isImmediatelyAchieved ? new Date() : null,
        notes: (notes || description || '').trim() || null,
        analysisSnapshot: analysisSnapshot || {},
      },
    });

    // Record initial contribution if > 0
    if (startSaved > 0) {
      await tx.goalContribution.create({
        data: {
          goalId: goal.id,
          userId,
          amount: startSaved,
          contributionType: 'ALLOCATION',
          contributionDate: new Date(),
          notes: 'Initial starting savings',
        },
      });
    }

    // Persist category expenditure plan recommendations
    if (Array.isArray(categoryPlans) && categoryPlans.length > 0) {
      for (const p of categoryPlans) {
        if (p.categoryId) {
          await tx.goalCategoryPlan.create({
            data: {
              goalId: goal.id,
              userId,
              categoryId: p.categoryId,
              historicalAverage: Number(p.historicalAverage) || 0,
              recommendedAmount: Number(p.recommendedAmount) || 0,
              adjustmentAmount: Number(p.adjustmentAmount) || 0,
              isEssential: Boolean(p.isEssential),
            },
          });
        }
      }
    }

    // Notification: Goal Activated
    const notifKey = `goal_activated_${goal.id}`;
    const existingNotif = await tx.notification.findFirst({
      where: {
        userId,
        payload: { path: ['dedupKey'], equals: notifKey },
      },
    });

    if (!existingNotif) {
      await tx.notification.create({
        data: {
          userId,
          accountId: goal.accountId || null,
          notificationType: 'GOAL_ACTIVATED',
          title: `Goal Activated: ${goal.name}`,
          message: `Your savings goal of ₹${targetAmt.toLocaleString('en-IN')} by ${targetD.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })} is active. Target savings: ₹${monthlyContribution.toLocaleString('en-IN')}/month.`,
          payload: {
            dedupKey: notifKey,
            goalId: goal.id,
            accountId: goal.accountId || null,
            targetAmount: targetAmt,
            monthlySavings: monthlyContribution,
            targetDate: targetD.toISOString(),
          },
        },
      });
    }

    return goal;
  });
};

/**
 * 3. Goal Progress & Trajectory Calculation
 */
const getGoalProgress = (goal) => {
  const target = Number(goal.targetAmount);
  const current = Number(goal.cachedCurrentAmount);
  const remainingAmount = Math.max(0, Number((target - current).toFixed(2)));
  const completionPercentage = target > 0 ? Number(((current / target) * 100).toFixed(2)) : 0;

  const now = new Date();
  const targetDate = new Date(goal.targetDate);
  const isPastTargetDate = targetDate < now;

  const { remainingDays, remainingWeeks, remainingMonths } = calculateTimeHorizon(now, targetDate);

  const requiredMonthlySavings = !isPastTargetDate && remainingAmount > 0
    ? Number((remainingAmount / remainingMonths).toFixed(2))
    : remainingAmount;

  // Expected progress benchmark based on elapsed time vs total timeframe
  const createdDate = new Date(goal.createdAt);
  const totalDurationDays = Math.max(1, (targetDate - createdDate) / (1000 * 60 * 60 * 24));
  const elapsedDays = Math.max(0, (now - createdDate) / (1000 * 60 * 60 * 24));
  const expectedPacePct = Math.min(100, (elapsedDays / totalDurationDays) * 100);

  const isDelayed = goal.status === 'IN_PROGRESS' && (isPastTargetDate || (expectedPacePct - completionPercentage > 20));

  let healthStatus = 'ON_TRACK';
  if (goal.status === 'ACHIEVED') {
    healthStatus = 'COMPLETED';
  } else if (goal.status === 'PAUSED') {
    healthStatus = 'PAUSED';
  } else if (isPastTargetDate) {
    healthStatus = 'OVERDUE';
  } else if (isDelayed) {
    healthStatus = 'BEHIND_PACE';
  }

  return {
    completionPercentage: Math.min(100, completionPercentage),
    remainingAmount,
    requiredMonthlySavings,
    remainingDays: isPastTargetDate ? 0 : remainingDays,
    remainingWeeks: isPastTargetDate ? 0 : remainingWeeks,
    remainingMonths: isPastTargetDate ? 0 : remainingMonths,
    isDelayed,
    healthStatus,
    expectedPacePct: Number(expectedPacePct.toFixed(1)),
  };
};

/**
 * 4. List User Goals with Dashboard Summary
 */
const listUserGoals = async (userId, options = {}) => {
  const { status, accountId } = options;

  const where = { userId };
  if (status) {
    where.status = status.toUpperCase();
  }
  if (accountId) {
    where.OR = [{ accountId }, { accountId: null }];
  }

  const goals = await prisma.financialGoal.findMany({
    where,
    include: {
      account: { select: { id: true, accountName: true, currency: true } },
      _count: { select: { contributions: true } },
    },
    orderBy: [{ status: 'asc' }, { priority: 'asc' }, { targetDate: 'asc' }],
  });

  let totalTarget = 0;
  let totalSaved = 0;
  let activeCount = 0;
  let achievedCount = 0;

  const formattedGoals = goals.map((g) => {
    const progress = getGoalProgress(g);
    const target = Number(g.targetAmount);
    const saved = Number(g.cachedCurrentAmount);

    totalTarget += target;
    totalSaved += saved;

    if (g.status === 'IN_PROGRESS') activeCount++;
    if (g.status === 'ACHIEVED') achievedCount++;

    return {
      id: g.id,
      name: g.name,
      targetAmount: target,
      currentAmount: saved,
      targetDate: g.targetDate.toISOString().split('T')[0],
      monthlyTargetContribution: Number(g.monthlyTargetContribution),
      priority: g.priority,
      status: g.status,
      notes: g.notes,
      achievedAt: g.achievedAt,
      contributionCount: g._count.contributions,
      progress,
    };
  });

  const totalRemaining = Math.max(0, Number((totalTarget - totalSaved).toFixed(2)));
  const overallProgressPercentage = totalTarget > 0
    ? Number(((totalSaved / totalTarget) * 100).toFixed(2))
    : 0;

  return {
    summary: {
      totalGoals: goals.length,
      activeGoals: activeCount,
      achievedGoals: achievedCount,
      totalTargetAmount: Number(totalTarget.toFixed(2)),
      totalAccumulatedSavings: Number(totalSaved.toFixed(2)),
      totalRemainingAmount: totalRemaining,
      overallProgressPercentage: Math.min(100, overallProgressPercentage),
    },
    goals: formattedGoals,
  };
};

/**
 * 5. Single Goal Details: Progress, Trajectory, Expenditure Plan Tracking, & Contributions
 */
const getGoalDetails = async (userId, goalId) => {
  const goal = await prisma.financialGoal.findFirst({
    where: { id: goalId, userId },
    include: {
      account: { select: { id: true, accountName: true, currency: true } },
      categoryPlans: {
        include: {
          category: { select: { id: true, name: true, icon: true, colorHex: true } },
        },
      },
      contributions: {
        orderBy: { contributionDate: 'desc' },
        include: {
          account: { select: { id: true, accountName: true } },
          transaction: { select: { id: true, merchantName: true, amount: true } },
        },
      },
    },
  });

  if (!goal) {
    const error = new Error('Financial goal not found');
    error.statusCode = 404;
    throw error;
  }

  const progress = getGoalProgress(goal);

  // --- Real-time Current Month Expenditure Tracking for Plan ---
  const now = new Date();
  const currentMonthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const currentMonthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999));

  // Current month actual spending per category
  const currentMonthTx = await prisma.transaction.findMany({
    where: {
      userId,
      deletedAt: null,
      status: { in: ['POSTED', 'RECONCILED'] },
      type: { in: ['DEBIT', 'FEE'] },
      transactionAt: { gte: currentMonthStart, lte: currentMonthEnd },
    },
    select: { categoryId: true, amount: true },
  });

  const currentSpendingMap = new Map();
  currentMonthTx.forEach((tx) => {
    currentSpendingMap.set(
      tx.categoryId,
      (currentSpendingMap.get(tx.categoryId) || 0) + Number(tx.amount)
    );
  });

  const trackedCategoryPlans = goal.categoryPlans.map((cp) => {
    const currentSpent = Number((currentSpendingMap.get(cp.categoryId) || 0).toFixed(2));
    const recLimit = Number(cp.recommendedAmount);
    const histAvg = Number(cp.historicalAverage);

    let planStatus = 'ON_TRACK';
    if (recLimit > 0) {
      if (currentSpent > recLimit) {
        planStatus = 'EXCEEDED';
      } else if (currentSpent >= recLimit * 0.85) {
        planStatus = 'WARNING';
      }
    }

    return {
      id: cp.id,
      categoryId: cp.categoryId,
      categoryName: cp.category?.name || 'Category',
      categoryIcon: cp.category?.icon || 'tag',
      categoryColor: cp.category?.colorHex || '#3B82F6',
      isEssential: cp.isEssential,
      historicalAverage: histAvg,
      recommendedAmount: recLimit,
      adjustmentAmount: Number(cp.adjustmentAmount),
      currentMonthSpent: currentSpent,
      planStatus,
    };
  });

  // --- Savings Progress Trajectory Chart Data ---
  // Generate trajectory points: Creation -> Target Date
  const trajectory = [];
  const created = new Date(goal.createdAt);
  const target = new Date(goal.targetDate);
  const totalMonths = Math.max(1, (target.getUTCFullYear() - created.getUTCFullYear()) * 12 + (target.getUTCMonth() - created.getUTCMonth()));
  const monthlyExpected = Number((Number(goal.targetAmount) / totalMonths).toFixed(2));

  let runningExpected = 0;
  for (let m = 0; m <= totalMonths; m++) {
    const pointDate = new Date(Date.UTC(created.getUTCFullYear(), created.getUTCMonth() + m, 1));
    trajectory.push({
      date: pointDate.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }),
      expectedSaved: Math.min(Number(goal.targetAmount), Number((runningExpected).toFixed(2))),
    });
    runningExpected += monthlyExpected;
  }

  return {
    id: goal.id,
    name: goal.name,
    targetAmount: Number(goal.targetAmount),
    currentAmount: Number(goal.cachedCurrentAmount),
    targetDate: goal.targetDate.toISOString().split('T')[0],
    monthlyTargetContribution: Number(goal.monthlyTargetContribution),
    priority: goal.priority,
    status: goal.status,
    notes: goal.notes,
    achievedAt: goal.achievedAt,
    createdAt: goal.createdAt,
    account: goal.account,
    progress,
    trajectory,
    categoryPlans: trackedCategoryPlans,
    contributions: goal.contributions.map((c) => ({
      id: c.id,
      amount: Number(c.amount),
      contributionDate: c.contributionDate.toISOString().split('T')[0],
      contributionType: c.contributionType,
      notes: c.notes,
      createdAt: c.createdAt,
    })),
  };
};

/**
 * 6. Record Savings Contribution (with duplicate protection & milestone triggers)
 */
const recordGoalContribution = async (userId, goalId, data) => {
  const {
    amount,
    contributionType = 'ALLOCATION',
    contributionDate = new Date(),
    notes,
    accountId,
    transactionId,
  } = data;

  const contribAmt = Number(amount);
  if (isNaN(contribAmt) || contribAmt <= 0) {
    const error = new Error('Contribution amount must be greater than zero');
    error.statusCode = 400;
    throw error;
  }

  return await prisma.$transaction(async (tx) => {
    const goal = await tx.financialGoal.findFirst({
      where: { id: goalId, userId },
    });

    if (!goal) {
      const error = new Error('Financial goal not found');
      error.statusCode = 404;
      throw error;
    }

    if (goal.status === 'ACHIEVED' || goal.status === 'CANCELLED') {
      const error = new Error(`Cannot add contribution to a goal with status: ${goal.status}`);
      error.statusCode = 400;
      throw error;
    }

    // Deduplication check: reject if identical contribution within 10 seconds
    const tenSecondsAgo = new Date(Date.now() - 10000);
    const existingRecent = await tx.goalContribution.findFirst({
      where: {
        goalId: goal.id,
        userId,
        amount: contribAmt,
        notes: notes || null,
        createdAt: { gte: tenSecondsAgo },
      },
    });

    if (existingRecent) {
      const error = new Error('Duplicate contribution detected. Please wait a moment before submitting again.');
      error.statusCode = 409;
      throw error;
    }

    // Insert contribution
    const contribution = await tx.goalContribution.create({
      data: {
        goalId: goal.id,
        userId,
        accountId: accountId || goal.accountId || null,
        transactionId: transactionId || null,
        amount: contribAmt,
        contributionType: contributionType.toUpperCase(),
        contributionDate: new Date(contributionDate),
        notes: notes ? notes.trim() : null,
      },
    });

    // Compute updated accumulated amount
    const prevAmount = Number(goal.cachedCurrentAmount);
    const newAmount = Number((prevAmount + contribAmt).toFixed(2));
    const targetAmount = Number(goal.targetAmount);
    const isNowAchieved = newAmount >= targetAmount;

    const prevPct = (prevAmount / targetAmount) * 100;
    const newPct = (newAmount / targetAmount) * 100;

    const updatedGoal = await tx.financialGoal.update({
      where: { id: goalId },
      data: {
        cachedCurrentAmount: newAmount,
        status: isNowAchieved ? 'ACHIEVED' : goal.status,
        achievedAt: isNowAchieved ? new Date() : goal.achievedAt,
      },
    });

    // Milestone Notifications: 25%, 50%, 75%
    const milestones = [25, 50, 75];
    for (const m of milestones) {
      if (prevPct < m && newPct >= m && newPct < 100) {
        const notifKey = `goal_milestone_${goal.id}_${m}`;
        const existing = await tx.notification.findFirst({
          where: {
            userId,
            payload: { path: ['dedupKey'], equals: notifKey },
          },
        });

        if (!existing) {
          await tx.notification.create({
            data: {
              userId,
              accountId: goal.accountId || null,
              notificationType: 'GOAL_MILESTONE',
              title: `Milestone: ${m}% of ${goal.name}`,
              message: `You've saved ₹${newAmount.toLocaleString('en-IN')} towards your ${goal.name} goal (${m}% milestone reached!). Keep going!`,
              payload: {
                dedupKey: notifKey,
                goalId: goal.id,
                accountId: goal.accountId || null,
                milestone: m,
                currentAmount: newAmount,
                targetAmount,
              },
            },
          });
        }
      }
    }

    // Goal Achieved Notification (100%)
    if (isNowAchieved) {
      const notifKey = `goal_achieved_${goal.id}`;
      const existing = await tx.notification.findFirst({
        where: {
          userId,
          payload: { path: ['dedupKey'], equals: notifKey },
        },
      });

      if (!existing) {
        await tx.notification.create({
          data: {
            userId,
            accountId: goal.accountId || null,
            notificationType: 'GOAL_ACHIEVED',
            title: `Goal Achieved! 🎉`,
            message: `Congratulations! You've successfully achieved your ${goal.name} savings goal of ₹${targetAmount.toLocaleString('en-IN')}.`,
            payload: {
              dedupKey: notifKey,
              goalId: goal.id,
              accountId: goal.accountId || null,
              targetAmount,
              accumulatedAmount: newAmount,
            },
          },
        });
      }
    }

    return {
      contribution,
      goal: updatedGoal,
      progress: getGoalProgress(updatedGoal),
    };
  });
};

/**
 * 7. Update Goal Parameters (Recalculates plan if target or date changes)
 */
const updateGoal = async (userId, goalId, updateData) => {
  const goal = await prisma.financialGoal.findFirst({
    where: { id: goalId, userId },
  });

  if (!goal) {
    const error = new Error('Financial goal not found');
    error.statusCode = 404;
    throw error;
  }

  const dataToUpdate = {};
  if (updateData.title !== undefined) dataToUpdate.name = updateData.title.trim();
  if (updateData.name !== undefined) dataToUpdate.name = updateData.name.trim();
  if (updateData.description !== undefined) dataToUpdate.notes = updateData.description.trim();
  if (updateData.notes !== undefined) dataToUpdate.notes = updateData.notes.trim();

  let targetAmountChanged = false;
  let targetDateChanged = false;

  if (updateData.targetAmount !== undefined) {
    const amt = Number(updateData.targetAmount);
    if (isNaN(amt) || amt <= 0) {
      const error = new Error('targetAmount must be greater than zero');
      error.statusCode = 400;
      throw error;
    }
    dataToUpdate.targetAmount = amt;
    targetAmountChanged = true;
  }

  if (updateData.targetDate !== undefined) {
    const d = new Date(updateData.targetDate);
    if (isNaN(d.getTime()) || d <= new Date()) {
      const error = new Error('targetDate must be a valid future date');
      error.statusCode = 400;
      throw error;
    }
    dataToUpdate.targetDate = d;
    targetDateChanged = true;
  }

  // Recalculate monthly target contribution if amount or date changed
  if (targetAmountChanged || targetDateChanged) {
    const newTarget = dataToUpdate.targetAmount || Number(goal.targetAmount);
    const newDate = dataToUpdate.targetDate || new Date(goal.targetDate);
    const { remainingMonths } = calculateTimeHorizon(new Date(), newDate);
    const remainingTarget = Math.max(0, newTarget - Number(goal.cachedCurrentAmount));
    dataToUpdate.monthlyTargetContribution = Number((remainingTarget / remainingMonths).toFixed(2));

    if (Number(goal.cachedCurrentAmount) >= newTarget) {
      dataToUpdate.status = 'ACHIEVED';
      dataToUpdate.achievedAt = new Date();
    }
  }

  return await prisma.financialGoal.update({
    where: { id: goalId },
    data: dataToUpdate,
  });
};

/**
 * 8. Update / Customize Category Expenditure Plan for a Goal
 */
const updateGoalCategoryPlan = async (userId, goalId, categoryPlans) => {
  const goal = await prisma.financialGoal.findFirst({
    where: { id: goalId, userId },
  });

  if (!goal) {
    const error = new Error('Financial goal not found');
    error.statusCode = 404;
    throw error;
  }

  if (!Array.isArray(categoryPlans)) {
    const error = new Error('categoryPlans must be an array');
    error.statusCode = 400;
    throw error;
  }

  return await prisma.$transaction(async (tx) => {
    for (const plan of categoryPlans) {
      if (plan.categoryId) {
        await tx.goalCategoryPlan.upsert({
          where: {
            goalId_categoryId: {
              goalId,
              categoryId: plan.categoryId,
            },
          },
          update: {
            recommendedAmount: Number(plan.recommendedAmount) || 0,
            adjustmentAmount: Number(plan.adjustmentAmount) || 0,
            isEssential: Boolean(plan.isEssential),
          },
          create: {
            goalId,
            userId,
            categoryId: plan.categoryId,
            historicalAverage: Number(plan.historicalAverage) || 0,
            recommendedAmount: Number(plan.recommendedAmount) || 0,
            adjustmentAmount: Number(plan.adjustmentAmount) || 0,
            isEssential: Boolean(plan.isEssential),
          },
        });
      }
    }

    return await tx.goalCategoryPlan.findMany({
      where: { goalId },
      include: { category: true },
    });
  });
};

/**
 * 9. Regenerate Plan Recommendations for an Existing Goal
 */
const regenerateGoalPlan = async (userId, goalId) => {
  const goal = await prisma.financialGoal.findFirst({
    where: { id: goalId, userId },
  });

  if (!goal) {
    const error = new Error('Financial goal not found');
    error.statusCode = 404;
    throw error;
  }

  const analysis = await analyzeSavingsGoal(userId, {
    title: goal.name,
    targetAmount: Number(goal.targetAmount),
    targetDate: goal.targetDate.toISOString().split('T')[0],
    alreadySavedAmount: Number(goal.cachedCurrentAmount),
    description: goal.notes || '',
  });

  // Persist updated plans
  await updateGoalCategoryPlan(userId, goalId, analysis.expenditurePlan.categories);

  // Update goal analysis snapshot
  await prisma.financialGoal.update({
    where: { id: goalId },
    data: {
      monthlyTargetContribution: analysis.savingsPlan.requiredMonthlySavings,
      analysisSnapshot: analysis,
    },
  });

  return analysis;
};

/**
 * 10. Pause, Resume, or Cancel Goal
 */
const updateGoalStatus = async (userId, goalId, status) => {
  const valid = ['IN_PROGRESS', 'PAUSED', 'CANCELLED'];
  if (!valid.includes(status?.toUpperCase())) {
    const error = new Error(`Invalid status. Must be one of: ${valid.join(', ')}`);
    error.statusCode = 400;
    throw error;
  }

  const goal = await prisma.financialGoal.findFirst({
    where: { id: goalId, userId },
  });

  if (!goal) {
    const error = new Error('Financial goal not found');
    error.statusCode = 404;
    throw error;
  }

  return await prisma.financialGoal.update({
    where: { id: goalId },
    data: { status: status.toUpperCase() },
  });
};

/**
 * 11. Delete Goal
 */
const deleteGoal = async (userId, goalId) => {
  const goal = await prisma.financialGoal.findFirst({
    where: { id: goalId, userId },
  });

  if (!goal) {
    const error = new Error('Financial goal not found');
    error.statusCode = 404;
    throw error;
  }

  await prisma.financialGoal.delete({
    where: { id: goalId },
  });

  return { id: goalId, deleted: true };
};

/**
 * 12. Retrieve Contribution History
 */
const getGoalContributions = async (userId, goalId) => {
  const goal = await prisma.financialGoal.findFirst({
    where: { id: goalId, userId },
  });

  if (!goal) {
    const error = new Error('Financial goal not found');
    error.statusCode = 404;
    throw error;
  }

  const contributions = await prisma.goalContribution.findMany({
    where: { goalId, userId },
    orderBy: { contributionDate: 'desc' },
    include: {
      account: { select: { id: true, accountName: true } },
    },
  });

  return contributions.map((c) => ({
    id: c.id,
    amount: Number(c.amount),
    contributionDate: c.contributionDate.toISOString().split('T')[0],
    contributionType: c.contributionType,
    notes: c.notes,
    createdAt: c.createdAt,
    account: c.account,
  }));
};

module.exports = {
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
};
