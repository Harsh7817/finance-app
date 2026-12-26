import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  RefreshControl,
  ActivityIndicator,
  Modal,
  TextInput,
  Alert,
} from 'react-native';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  AlertTriangle,
  Edit2,
  Trash2,
  CheckCircle2,
  Clock,
  PieChart,
  DollarSign,
  ArrowRight,
  Sparkles,
  HelpCircle,
  X,
  Check,
} from 'lucide-react-native';
import { api } from '../api';
import { formatCurrency } from '../theme';

const { width } = Dimensions.get('window');

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

export default function BudgetScreen({
  theme,
  onNavigate,
  onBack,
  highlightCategoryId = null,
  selectedAccount = null,
}) {
  const currentDate = new Date();
  const [selectedYear, setSelectedYear] = useState(currentDate.getUTCFullYear());
  const [selectedMonth, setSelectedMonth] = useState(currentDate.getUTCMonth() + 1); // 1-12
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [dashboardData, setDashboardData] = useState(null);
  const [categories, setCategories] = useState([]);
  const [dismissWarning, setDismissWarning] = useState(false);

  // Set Budget Modal / Creation State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [step, setStep] = useState(1); // 1: Select Categories, 2: Enter Amounts, 3: Review
  const [selectedCategoryIds, setSelectedCategoryIds] = useState([]);
  const [categoryAmounts, setCategoryAmounts] = useState({}); // { catId: '4000' }

  // Edit Single Budget Modal State
  const [editingBudget, setEditingBudget] = useState(null);
  const [editAmountText, setEditAmountText] = useState('');

  const fetchDashboard = async (y, m) => {
    setLoading(true);
    try {
      const accParam = selectedAccount?.id ? `&accountId=${selectedAccount.id}` : '';
      const [res, cats] = await Promise.all([
        api.getBudgetSummary(`?year=${y}&month=${m}${accParam}`),
        api.getCategories(),
      ]);
      setDashboardData(res);
      // Filter out income or transfer categories for budgeting
      const expenseCats = (Array.isArray(cats) ? cats : []).filter(
        (c) => c.categoryType === 'EXPENSE' && c.name !== 'Miscellaneous Expense'
      );
      setCategories(expenseCats);
    } catch (err) {
      console.warn('Failed to load budget dashboard:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchDashboard(selectedYear, selectedMonth);
  }, [selectedYear, selectedMonth, selectedAccount?.id]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchDashboard(selectedYear, selectedMonth);
  };

  const handlePrevMonth = () => {
    if (selectedMonth === 1) {
      setSelectedYear((prev) => prev - 1);
      setSelectedMonth(12);
    } else {
      setSelectedMonth((prev) => prev - 1);
    }
  };

  const handleNextMonth = () => {
    if (selectedMonth === 12) {
      setSelectedYear((prev) => prev + 1);
      setSelectedMonth(1);
    } else {
      setSelectedMonth((prev) => prev + 1);
    }
  };

  // Open "Set Budget" Modal flow
  const handleOpenSetBudget = () => {
    // Pre-populate with already budgeted categories for convenience
    const existing = dashboardData?.categoryBudgets || [];
    const preselected = existing.map((b) => b.category?.id).filter(Boolean);
    const preAmounts = {};
    existing.forEach((b) => {
      if (b.category?.id) {
        preAmounts[b.category.id] = String(b.limitAmount);
      }
    });

    setSelectedCategoryIds(preselected.length > 0 ? preselected : []);
    setCategoryAmounts(preAmounts);
    setStep(1);
    setShowCreateModal(true);
  };

  const toggleCategorySelection = (catId) => {
    setSelectedCategoryIds((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId]
    );
  };

  const handleSaveBudgetBatch = async () => {
    const budgetItems = selectedCategoryIds.map((catId) => {
      const amt = parseFloat(categoryAmounts[catId]);
      const cat = categories.find((c) => c.id === catId);
      return {
        categoryId: catId,
        limitAmount: isNaN(amt) ? 0 : amt,
        name: cat ? `${cat.name} Budget` : 'Category Budget',
      };
    });

    // Validation
    const invalid = budgetItems.some((b) => !b.limitAmount || b.limitAmount <= 0);
    if (invalid) {
      return Alert.alert('Invalid Amount', 'Please enter a valid positive budget amount for all selected categories.');
    }

    setLoading(true);
    try {
      await api.setMonthlyBudgets({
        year: selectedYear,
        month: selectedMonth,
        budgets: budgetItems,
        accountId: selectedAccount?.id || null,
      });

      setShowCreateModal(false);
      Alert.alert('Budgets Saved', `Successfully updated monthly budgets for ${MONTH_NAMES[selectedMonth - 1]} ${selectedYear}.`);
      fetchDashboard(selectedYear, selectedMonth);
    } catch (err) {
      Alert.alert('Error', err.message || 'Failed to save budgets.');
    } finally {
      setLoading(false);
    }
  };

  // Handle Edit Single Budget
  const handleOpenEditSingle = (budget) => {
    setEditingBudget(budget);
    setEditAmountText(String(budget.limitAmount));
  };

  const handleSaveEditSingle = async () => {
    const amt = parseFloat(editAmountText);
    if (isNaN(amt) || amt <= 0) {
      return Alert.alert('Invalid Amount', 'Please enter a positive budget amount.');
    }

    setLoading(true);
    try {
      await api.updateBudget(editingBudget.id, { limitAmount: amt });
      setEditingBudget(null);
      Alert.alert('Budget Updated', `Budget amount updated to ₹${amt.toLocaleString('en-IN')}.`);
      fetchDashboard(selectedYear, selectedMonth);
    } catch (err) {
      Alert.alert('Error', err.message || 'Failed to update budget.');
    } finally {
      setLoading(false);
    }
  };

  // Handle Delete Single Budget
  const handleDeleteBudget = (budget) => {
    Alert.alert(
      'Remove Budget',
      `Are you sure you want to remove the budget for ${budget.category?.name || budget.name}? Existing transactions will not be deleted.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            setLoading(true);
            try {
              await api.deleteBudget(budget.id);
              fetchDashboard(selectedYear, selectedMonth);
            } catch (err) {
              Alert.alert('Error', err.message || 'Failed to delete budget.');
            } finally {
              setLoading(false);
            }
          },
        },
      ]
    );
  };

  // Calculated batch total for creation modal
  const batchTotal = useMemo(() => {
    return selectedCategoryIds.reduce((sum, catId) => {
      const val = parseFloat(categoryAmounts[catId]);
      return sum + (isNaN(val) ? 0 : val);
    }, 0);
  }, [selectedCategoryIds, categoryAmounts]);

  const summary = dashboardData?.summary || {
    totalBudget: 0,
    totalSpent: 0,
    remainingBudget: 0,
    budgetUtilization: 0,
    budgetedCategoriesCount: 0,
  };

  const uncategorized = dashboardData?.uncategorized || { hasWarning: false };
  const categoryBudgets = dashboardData?.categoryBudgets || [];

  return (
    <View style={[styles.container, { backgroundColor: theme.bg }]}>
      {/* Top Header */}
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={onBack} style={styles.backBtn}>
            <ChevronLeft size={24} color={theme.textPrimary} />
          </TouchableOpacity>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, marginRight: 8 }}>
            <Text style={[styles.headerTitle, { color: theme.textPrimary }]} numberOfLines={1}>Budgets</Text>
            {selectedAccount?.accountName ? (
              <View style={[styles.accountTag, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}>
                <Text style={[styles.accountTagText, { color: theme.textMuted }]} numberOfLines={1}>
                  {selectedAccount.accountName}
                </Text>
              </View>
            ) : null}
          </View>
          <TouchableOpacity
            style={[styles.setBudgetBtn, { backgroundColor: theme.primary }]}
            onPress={handleOpenSetBudget}
          >
            <Plus size={16} color="#FFFFFF" strokeWidth={2.6} />
            <Text style={styles.setBudgetBtnText}>Set Budget</Text>
          </TouchableOpacity>
        </View>

        {/* Month Navigation Carousel */}
        <View style={[styles.monthNavigator, { backgroundColor: theme.surfaceAlt }]}>
          <TouchableOpacity onPress={handlePrevMonth} style={styles.arrowBtn}>
            <ChevronLeft size={20} color={theme.textPrimary} />
          </TouchableOpacity>
          <View style={styles.monthDisplay}>
            <Text style={[styles.monthText, { color: theme.textPrimary }]}>
              {MONTH_NAMES[selectedMonth - 1]} {selectedYear}
            </Text>
            <Text style={[styles.dateRangeSub, { color: theme.textMuted }]}>
              1 {MONTH_NAMES[selectedMonth - 1].slice(0, 3)} – {new Date(selectedYear, selectedMonth, 0).getDate()} {MONTH_NAMES[selectedMonth - 1].slice(0, 3)}
            </Text>
          </View>
          <TouchableOpacity onPress={handleNextMonth} style={styles.arrowBtn}>
            <ChevronRight size={20} color={theme.textPrimary} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.primary} />}
      >
        {/* Uncategorized Warning Banner */}
        {uncategorized.hasWarning && !dismissWarning && (
          <View
            style={[styles.warningBanner, { backgroundColor: 'rgba(245, 158, 11, 0.12)', borderColor: 'rgba(245, 158, 11, 0.3)' }]}
          >
            <TouchableOpacity
              style={{ flex: 1, flexDirection: 'row', gap: 10 }}
              onPress={() => onNavigate && onNavigate('importPreview')}
              activeOpacity={0.8}
            >
              <AlertTriangle size={20} color="#D97706" style={{ marginTop: 2 }} />
              <View style={{ flex: 1 }}>
                <Text style={styles.warningTitle}>Uncategorized Expenditure</Text>
                <Text style={[styles.warningMsg, { color: theme.textPrimary }]}>
                  {uncategorized.warningMessage}
                </Text>
                <Text style={styles.warningLink}>Tap to review & categorize →</Text>
              </View>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setDismissWarning(true)}
              style={styles.warningDismissBtn}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <X size={16} color="#D97706" />
            </TouchableOpacity>
          </View>
        )}

        {/* Overall Summary Card */}
        <View style={[styles.summaryCard, { backgroundColor: theme.surface, borderColor: theme.border }, theme.cardShadowSoft]}>
          <View style={styles.summaryTop}>
            <View>
              <Text style={[styles.summaryLabel, { color: theme.textMuted }]}>Total Monthly Budget</Text>
              <Text style={[styles.summaryTotalAmount, { color: theme.textPrimary }]}>
                {formatCurrency(summary.totalBudget)}
              </Text>
            </View>
            <View style={[styles.utilizationPill, { backgroundColor: summary.isOverspent ? 'rgba(239, 68, 68, 0.15)' : 'rgba(16, 185, 129, 0.15)' }]}>
              <Text style={[styles.utilizationText, { color: summary.isOverspent ? '#DC2626' : '#059669' }]}>
                {summary.budgetUtilization}% Used
              </Text>
            </View>
          </View>

          {/* Progress bar container */}
          <View style={[styles.progressBarTrack, { backgroundColor: theme.borderLight }]}>
            <View
              style={[
                styles.progressBarFill,
                {
                  width: `${Math.min(100, summary.budgetUtilization)}%`,
                  backgroundColor: summary.isOverspent ? '#EF4444' : (summary.budgetUtilization >= 80 ? '#F59E0B' : theme.primary),
                },
              ]}
            />
          </View>

          <View style={styles.summaryStatsRow}>
            <View style={styles.statCol}>
              <Text style={[styles.statLabel, { color: theme.textMuted }]}>Spent</Text>
              <Text style={[styles.statValue, { color: theme.textPrimary }]}>
                {formatCurrency(summary.totalSpent)}
              </Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statCol}>
              <Text style={[styles.statLabel, { color: theme.textMuted }]}>Remaining</Text>
              <Text
                style={[
                  styles.statValue,
                  { color: summary.remainingBudget < 0 ? '#DC2626' : '#10B981' },
                ]}
              >
                {formatCurrency(summary.remainingBudget)}
              </Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statCol}>
              <Text style={[styles.statLabel, { color: theme.textMuted }]}>Categories</Text>
              <Text style={[styles.statValue, { color: theme.textPrimary }]}>
                {summary.budgetedCategoriesCount}
              </Text>
            </View>
          </View>
        </View>

        {/* Category-Wise Budget Cards Header */}
        <View style={styles.sectionHeaderRow}>
          <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
            Category Budgets ({categoryBudgets.length})
          </Text>
        </View>

        {/* Empty State */}
        {categoryBudgets.length === 0 ? (
          <View style={[styles.emptyCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <PieChart size={40} color={theme.textMuted} />
            <Text style={[styles.emptyTitle, { color: theme.textPrimary }]}>No Budgets Configured</Text>
            <Text style={[styles.emptySub, { color: theme.textMuted }]}>
              You haven't set any category budgets for {MONTH_NAMES[selectedMonth - 1]} {selectedYear}. Set budgets to monitor your spending automatically.
            </Text>
            <TouchableOpacity
              style={[styles.emptyActionBtn, { backgroundColor: theme.primary }]}
              onPress={handleOpenSetBudget}
            >
              <Plus size={16} color="#FFFFFF" strokeWidth={2.5} />
              <Text style={styles.emptyActionBtnText}>Set Monthly Budget</Text>
            </TouchableOpacity>
          </View>
        ) : (
          categoryBudgets.map((b) => {
            const { tracking } = b;
            const isHighlighted = highlightCategoryId === b.category?.id;
            const isOver = tracking.isOverspent;
            const status = tracking.statusBadge;

            let badgeBg = 'rgba(16, 185, 129, 0.12)';
            let badgeColor = '#059669';
            let badgeText = 'On Track';

            if (status === 'OVER_BUDGET') {
              badgeBg = 'rgba(239, 68, 68, 0.12)';
              badgeColor = '#DC2626';
              badgeText = 'Over Budget';
            } else if (status === 'NEAR_LIMIT') {
              badgeBg = 'rgba(245, 158, 11, 0.15)';
              badgeColor = '#D97706';
              badgeText = 'Near Limit';
            } else if (status === 'APPROACHING_LIMIT') {
              badgeBg = 'rgba(245, 158, 11, 0.12)';
              badgeColor = '#D97706';
              badgeText = 'Approaching Limit';
            }

            return (
              <View
                key={b.id}
                style={[
                  styles.categoryCard,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                  theme.cardShadowSoft,
                  isHighlighted && { borderColor: theme.primary, borderWidth: 2 },
                ]}
              >
                <View style={styles.catCardHeader}>
                  <View style={styles.catCardTitleLeft}>
                    <View style={[styles.catIconBox, { backgroundColor: b.category?.colorHex || theme.primary }]}>
                      <Text style={styles.catIconLetter}>
                        {(b.category?.name || b.name).charAt(0)}
                      </Text>
                    </View>
                    <View>
                      <Text style={[styles.catName, { color: theme.textPrimary }]} numberOfLines={1}>
                        {b.category?.name || b.name}
                      </Text>
                      <Text style={[styles.catBudgetSub, { color: theme.textMuted }]}>
                        Budget: {formatCurrency(b.limitAmount)}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.catCardActions}>
                    <View style={[styles.statusBadge, { backgroundColor: badgeBg }]}>
                      <Text style={[styles.statusBadgeText, { color: badgeColor }]}>{badgeText}</Text>
                    </View>
                    <TouchableOpacity onPress={() => handleOpenEditSingle(b)} style={styles.cardActionIconBtn}>
                      <Edit2 size={16} color={theme.textMuted} />
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => handleDeleteBudget(b)} style={styles.cardActionIconBtn}>
                      <Trash2 size={16} color="#EF4444" />
                    </TouchableOpacity>
                  </View>
                </View>

                {/* Progress Bar */}
                <View style={[styles.catProgressTrack, { backgroundColor: theme.borderLight }]}>
                  <View
                    style={[
                      styles.catProgressFill,
                      {
                        width: `${Math.min(100, tracking.utilizationPercentage)}%`,
                        backgroundColor: isOver ? '#EF4444' : (tracking.utilizationPercentage >= 80 ? '#F59E0B' : theme.primary),
                      },
                    ]}
                  />
                </View>

                {/* Numbers row */}
                <View style={styles.catNumbersRow}>
                  <Text style={[styles.catNumbersText, { color: theme.textPrimary }]}>
                    Spent: <Text style={{ fontWeight: '700' }}>{formatCurrency(tracking.actualExpenditure)}</Text>
                  </Text>
                  <Text style={[styles.catNumbersText, { color: theme.textPrimary }]}>
                    {tracking.remainingBudget < 0 ? (
                      <Text style={{ color: '#DC2626', fontWeight: '700' }}>
                        Over by {formatCurrency(Math.abs(tracking.remainingBudget))}
                      </Text>
                    ) : (
                      <Text style={{ color: '#059669', fontWeight: '700' }}>
                        {formatCurrency(tracking.remainingBudget)} left
                      </Text>
                    )}
                  </Text>
                  <Text style={[styles.catNumbersText, { color: theme.textMuted }]}>
                    {tracking.utilizationPercentage}%
                  </Text>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* Set Monthly Budget Modal Flow */}
      <Modal visible={showCreateModal} animationType="slide" transparent>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalSheet, { backgroundColor: theme.surface }]}>
            {/* Modal Header */}
            <View style={styles.modalHeader}>
              <View>
                <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>
                  {step === 1 && 'Select Expense Categories'}
                  {step === 2 && 'Set Category Amounts'}
                  {step === 3 && 'Review Monthly Budget'}
                </Text>
                <Text style={[styles.modalSub, { color: theme.textMuted }]}>
                  For {MONTH_NAMES[selectedMonth - 1]} {selectedYear}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setShowCreateModal(false)}>
                <X size={22} color={theme.textPrimary} />
              </TouchableOpacity>
            </View>

            {/* Step 1: Select Categories */}
            {step === 1 && (
              <View style={{ flex: 1 }}>
                <Text style={[styles.stepDesc, { color: theme.textMuted }]}>
                  Choose which expense categories you want to set budgets for.
                </Text>
                <ScrollView style={{ flex: 1, marginVertical: 8 }}>
                  {categories.map((cat) => {
                    const isSelected = selectedCategoryIds.includes(cat.id);
                    return (
                      <TouchableOpacity
                        key={cat.id}
                        onPress={() => toggleCategorySelection(cat.id)}
                        style={[
                          styles.catSelectItem,
                          { borderColor: theme.border, backgroundColor: theme.surfaceAlt },
                          isSelected && { borderColor: theme.primary, backgroundColor: 'rgba(67, 97, 238, 0.08)' },
                        ]}
                      >
                        <View style={[styles.checkCircle, isSelected && { backgroundColor: theme.primary, borderColor: theme.primary }]}>
                          {isSelected && <Check size={12} color="#FFFFFF" strokeWidth={3} />}
                        </View>
                        <View style={[styles.catIconDot, { backgroundColor: cat.colorHex || theme.primary }]} />
                        <Text style={[styles.catSelectName, { color: theme.textPrimary }]}>{cat.name}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
                <TouchableOpacity
                  style={[styles.primaryActionBtn, { backgroundColor: theme.primary }]}
                  onPress={() => {
                    if (selectedCategoryIds.length === 0) {
                      return Alert.alert('Select Category', 'Please select at least one category.');
                    }
                    setStep(2);
                  }}
                >
                  <Text style={styles.primaryActionBtnText}>Next: Enter Amounts ({selectedCategoryIds.length})</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Step 2: Enter Amounts */}
            {step === 2 && (
              <View style={{ flex: 1 }}>
                <Text style={[styles.stepDesc, { color: theme.textMuted }]}>
                  Enter the monthly limit in Indian Rupees (₹) for each category.
                </Text>
                <ScrollView style={{ flex: 1, marginVertical: 8 }}>
                  {selectedCategoryIds.map((catId) => {
                    const cat = categories.find((c) => c.id === catId);
                    return (
                      <View key={catId} style={[styles.amountInputRow, { borderColor: theme.border }]}>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.amountCatName, { color: theme.textPrimary }]}>
                            {cat?.name || 'Category'}
                          </Text>
                          <Text style={[styles.rupeePrefix, { color: theme.textMuted }]}>Monthly limit</Text>
                        </View>
                        <View style={styles.inputWrap}>
                          <Text style={[styles.currencySymbol, { color: theme.textPrimary }]}>₹</Text>
                          <TextInput
                            style={[styles.amountInput, { color: theme.textPrimary, borderColor: theme.border }]}
                            placeholder="0"
                            placeholderTextColor={theme.textMuted}
                            keyboardType="numeric"
                            value={categoryAmounts[catId] || ''}
                            onChangeText={(txt) => setCategoryAmounts((prev) => ({ ...prev, [catId]: txt }))}
                          />
                        </View>
                      </View>
                    );
                  })}
                </ScrollView>
                <View style={styles.modalBtnRow}>
                  <TouchableOpacity style={[styles.secondaryBtn, { borderColor: theme.border }]} onPress={() => setStep(1)}>
                    <Text style={[styles.secondaryBtnText, { color: theme.textPrimary }]}>Back</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.primaryActionBtn, { flex: 1, backgroundColor: theme.primary }]}
                    onPress={() => setStep(3)}
                  >
                    <Text style={styles.primaryActionBtnText}>Review Total: ₹{batchTotal.toLocaleString('en-IN')}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* Step 3: Review & Save */}
            {step === 3 && (
              <View style={{ flex: 1 }}>
                <View style={[styles.reviewTotalBox, { backgroundColor: theme.surfaceAlt }]}>
                  <Text style={[styles.reviewTotalLabel, { color: theme.textMuted }]}>Total Monthly Budget</Text>
                  <Text style={[styles.reviewTotalAmt, { color: theme.textPrimary }]}>
                    {formatCurrency(batchTotal)}
                  </Text>
                  <Text style={[styles.reviewPeriodTag, { color: theme.primary }]}>
                    {MONTH_NAMES[selectedMonth - 1]} {selectedYear}
                  </Text>
                </View>

                <ScrollView style={{ flex: 1, marginVertical: 8 }}>
                  {selectedCategoryIds.map((catId) => {
                    const cat = categories.find((c) => c.id === catId);
                    const amt = parseFloat(categoryAmounts[catId]) || 0;
                    return (
                      <View key={catId} style={[styles.reviewRow, { borderBottomColor: theme.border }]}>
                        <Text style={[styles.reviewCatName, { color: theme.textPrimary }]}>{cat?.name}</Text>
                        <Text style={[styles.reviewCatAmt, { color: theme.textPrimary }]}>{formatCurrency(amt)}</Text>
                      </View>
                    );
                  })}
                </ScrollView>

                <View style={styles.modalBtnRow}>
                  <TouchableOpacity style={[styles.secondaryBtn, { borderColor: theme.border }]} onPress={() => setStep(2)}>
                    <Text style={[styles.secondaryBtnText, { color: theme.textPrimary }]}>Back</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.primaryActionBtn, { flex: 1, backgroundColor: theme.primary }]}
                    onPress={handleSaveBudgetBatch}
                  >
                    <Text style={styles.primaryActionBtnText}>Confirm & Save Budget</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>
        </View>
      </Modal>

      {/* Edit Single Budget Modal */}
      <Modal visible={!!editingBudget} animationType="fade" transparent>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: theme.surface }]}>
            <Text style={[styles.modalTitle, { color: theme.textPrimary, marginBottom: 4 }]}>
              Edit {editingBudget?.category?.name || editingBudget?.name} Budget
            </Text>
            <Text style={[styles.modalSub, { color: theme.textMuted, marginBottom: 14 }]}>
              Update spending limit for {MONTH_NAMES[selectedMonth - 1]} {selectedYear}
            </Text>

            <View style={styles.inputWrap}>
              <Text style={[styles.currencySymbol, { color: theme.textPrimary }]}>₹</Text>
              <TextInput
                style={[styles.amountInput, { color: theme.textPrimary, borderColor: theme.border, flex: 1 }]}
                keyboardType="numeric"
                value={editAmountText}
                onChangeText={setEditAmountText}
              />
            </View>

            <View style={[styles.modalBtnRow, { marginTop: 16 }]}>
              <TouchableOpacity
                style={[styles.secondaryBtn, { borderColor: theme.border }]}
                onPress={() => setEditingBudget(null)}
              >
                <Text style={[styles.secondaryBtnText, { color: theme.textPrimary }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.primaryActionBtn, { flex: 1, backgroundColor: theme.primary }]}
                onPress={handleSaveEditSingle}
              >
                <Text style={styles.primaryActionBtnText}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10, borderBottomWidth: 1 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  backBtn: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '800' },
  setBudgetBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14 },
  setBudgetBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 12 },
  monthNavigator: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 16,
  },
  arrowBtn: { padding: 6 },
  monthDisplay: { alignItems: 'center' },
  monthText: { fontSize: 14, fontWeight: '800' },
  dateRangeSub: { fontSize: 10, marginTop: 1 },
  scrollContent: { paddingHorizontal: 16, paddingBottom: 100, paddingTop: 10 },
  warningBanner: {
    flexDirection: 'row',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 12,
  },
  warningTitle: { fontSize: 12, fontWeight: '800', color: '#D97706', marginBottom: 2 },
  warningMsg: { fontSize: 11, lineHeight: 15 },
  warningLink: { fontSize: 11, fontWeight: '700', color: '#D97706', marginTop: 4 },
  warningDismissBtn: {
    padding: 2,
    marginLeft: 6,
    alignSelf: 'flex-start',
  },
  summaryCard: { padding: 16, borderRadius: 20, borderWidth: 1, marginBottom: 16 },
  summaryTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 },
  summaryLabel: { fontSize: 11, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
  summaryTotalAmount: { fontSize: 24, fontWeight: '800', marginTop: 2 },
  utilizationPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  utilizationText: { fontSize: 11, fontWeight: '800' },
  progressBarTrack: { height: 8, borderRadius: 4, overflow: 'hidden', marginBottom: 14 },
  progressBarFill: { height: '100%', borderRadius: 4 },
  summaryStatsRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  statCol: { flex: 1, alignItems: 'center' },
  statLabel: { fontSize: 10, fontWeight: '600', marginBottom: 2 },
  statValue: { fontSize: 14, fontWeight: '800' },
  statDivider: { width: 1, height: 24, backgroundColor: '#E5E7EB' },
  sectionHeaderRow: { marginBottom: 10 },
  sectionTitle: { fontSize: 16, fontWeight: '800' },
  emptyCard: { padding: 24, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontSize: 16, fontWeight: '700', marginTop: 10, marginBottom: 4 },
  emptySub: { fontSize: 12, textAlign: 'center', lineHeight: 17, marginBottom: 16, paddingHorizontal: 10 },
  emptyActionBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 14 },
  emptyActionBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  categoryCard: { padding: 14, borderRadius: 18, borderWidth: 1, marginBottom: 10 },
  catCardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  catCardTitleLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  catIconBox: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  catIconLetter: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 },
  catName: { fontSize: 14, fontWeight: '700' },
  catBudgetSub: { fontSize: 11, marginTop: 1 },
  catCardActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  statusBadgeText: { fontSize: 10, fontWeight: '700' },
  cardActionIconBtn: { padding: 4 },
  catProgressTrack: { height: 6, borderRadius: 3, overflow: 'hidden', marginBottom: 8 },
  catProgressFill: { height: '100%', borderRadius: 3 },
  catNumbersRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  catNumbersText: { fontSize: 11 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalSheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, height: '80%' },
  modalCard: { margin: 20, padding: 20, borderRadius: 20 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { fontSize: 18, fontWeight: '800' },
  modalSub: { fontSize: 12, marginTop: 2 },
  stepDesc: { fontSize: 12, marginBottom: 8 },
  catSelectItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 8,
    gap: 10,
  },
  checkCircle: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: '#ccc', alignItems: 'center', justifyContent: 'center' },
  catIconDot: { width: 10, height: 10, borderRadius: 5 },
  catSelectName: { fontSize: 14, fontWeight: '600' },
  amountInputRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  amountCatName: { fontSize: 14, fontWeight: '600' },
  rupeePrefix: { fontSize: 11 },
  inputWrap: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  currencySymbol: { fontSize: 16, fontWeight: '700' },
  amountInput: {
    width: 100,
    height: 38,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'right',
  },
  primaryActionBtn: { paddingVertical: 12, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  primaryActionBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  secondaryBtn: { paddingHorizontal: 16, paddingVertical: 12, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  secondaryBtnText: { fontWeight: '700', fontSize: 14 },
  modalBtnRow: { flexDirection: 'row', gap: 10, marginTop: 10 },
  reviewTotalBox: { padding: 16, borderRadius: 14, alignItems: 'center', marginBottom: 12 },
  reviewTotalLabel: { fontSize: 11, fontWeight: '600', textTransform: 'uppercase' },
  reviewTotalAmt: { fontSize: 24, fontWeight: '800', marginVertical: 2 },
  reviewPeriodTag: { fontSize: 11, fontWeight: '700' },
  reviewRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  reviewCatName: { fontSize: 13, fontWeight: '600' },
  reviewCatAmt: { fontSize: 13, fontWeight: '700' },
  accountTag: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 8,
    borderWidth: 1,
    maxWidth: 130,
  },
  accountTagText: {
    fontSize: 11,
    fontWeight: '600',
  },
});

