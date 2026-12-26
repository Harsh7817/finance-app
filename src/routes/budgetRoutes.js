const express = require('express');
const {
  addBudget,
  listBudgets,
  getSummary,
  getAlerts,
  getHistory,
  modifyBudget,
  removeBudget,
} = require('../controllers/budgetController');
const { authenticate } = require('../middlewares/authMiddleware');

const router = express.Router();

// Require authentication for all budget routes
router.use(authenticate);

// Budget CRUD & Tracking
router.post('/', addBudget);
router.get('/', listBudgets);
router.get('/summary', getSummary);
router.get('/alerts', getAlerts);
router.get('/history', getHistory);
router.put('/:id', modifyBudget);
router.patch('/:id', modifyBudget);
router.delete('/:id', removeBudget);

module.exports = router;
