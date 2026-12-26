const express = require('express');
const {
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
} = require('../controllers/goalController');
const { authenticate } = require('../middlewares/authMiddleware');
const {
  validateAnalysisInput,
  validateGoalInput,
  validateContributionInput,
} = require('../middlewares/validateGoal');

const router = express.Router();

// Require authentication for all goal endpoints
router.use(authenticate);

// 1. Financial History Analysis & Savings Plan Generation (without saving)
router.post('/analyze', validateAnalysisInput, analyzeGoal);

// 2. Goal Creation & List
router.post('/', validateGoalInput, addGoal);
router.get('/', getGoals);

// 3. Single Goal Details & Management
router.get('/:id', getGoalById);
router.patch('/:id', modifyGoal);
router.put('/:id', modifyGoal);
router.delete('/:id', removeGoal);

// 4. Status Update (Pause, Resume, Cancel)
router.put('/:id/status', modifyGoalStatus);
router.patch('/:id/status', modifyGoalStatus);

// 5. Contributions Management
router.post('/:id/contributions', validateContributionInput, addContribution);
router.get('/:id/contributions', getContributions);

// 6. Expenditure Plan Customization & Regeneration
router.put('/:id/plan', modifyGoalPlan);
router.post('/:id/regenerate-plan', regeneratePlan);

module.exports = router;
