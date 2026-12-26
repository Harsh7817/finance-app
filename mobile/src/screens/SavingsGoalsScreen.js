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
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import {
  ChevronLeft,
  Plus,
  Target,
  Calendar,
  CheckCircle2,
  Clock,
  TrendingUp,
  AlertTriangle,
  AlertOctagon,
  Sparkles,
  Edit2,
  Trash2,
  PauseCircle,
  PlayCircle,
  X,
  Check,
  ArrowRight,
  Info,
  DollarSign,
  PieChart,
} from 'lucide-react-native';
import { api } from '../api';
import { formatCurrency } from '../theme';

const { width, height } = Dimensions.get('window');

export default function SavingsGoalsScreen({
  theme,
  onNavigate,
  onBack,
  initialGoalId = null,
  selectedAccount = null,
}) {
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Dashboard State
  const [goalsSummary, setGoalsSummary] = useState(null);
  const [goalsList, setGoalsList] = useState([]);
  const [selectedStatusFilter, setSelectedStatusFilter] = useState('ALL'); // 'ALL' | 'ACTIVE' | 'ACHIEVED'

  // Selected Goal Details State (when opening a specific goal)
  const [activeGoalId, setActiveGoalId] = useState(initialGoalId);
  const [activeGoalDetails, setActiveGoalDetails] = useState(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  // --- Wizard State (Create Goal) ---
  const [showWizard, setShowWizard] = useState(false);
  const [wizardStep, setWizardStep] = useState(1); // 1: Input, 2: Plan Review / Edit
  const [analyzing, setAnalyzing] = useState(false);

  const [formTitle, setFormTitle] = useState('');
  const [formTargetAmount, setFormTargetAmount] = useState('');
  const [formAlreadySaved, setFormAlreadySaved] = useState('');
  const [formTargetMonths, setFormTargetMonths] = useState('6'); // Default 6 months
  const [formDescription, setFormDescription] = useState('');

  // Generated Plan State
  const [generatedAnalysis, setGeneratedAnalysis] = useState(null);
  const [customizedCategoryPlans, setCustomizedCategoryPlans] = useState([]);

  // --- Contribution Modal State ---
  const [showContributionModal, setShowContributionModal] = useState(false);
  const [contributionAmountText, setContributionAmountText] = useState('');
  const [contributionNotes, setContributionNotes] = useState('');
  const [submittingContribution, setSubmittingContribution] = useState(false);

  // --- Edit Goal Modal State ---
  const [showEditGoalModal, setShowEditGoalModal] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editTargetAmount, setEditTargetAmount] = useState('');
  const [editTargetDate, setEditTargetDate] = useState('');
  const [editNotes, setEditNotes] = useState('');

  // Fetch Goals Dashboard
  const fetchGoals = async () => {
    setLoading(true);
    try {
      const accParam = selectedAccount?.id ? `?accountId=${selectedAccount.id}` : '';
      const res = await api.getGoals(accParam);
      const data = res?.summary !== undefined ? res : (res?.data || {});
      setGoalsSummary(data.summary || null);
      setGoalsList(data.goals || []);
    } catch (err) {
      console.warn('Failed to load savings goals:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  // Fetch Single Goal Details
  const fetchGoalDetails = async (goalId) => {
    if (!goalId) return;
    setLoadingDetails(true);
    try {
      const res = await api.getGoalDetails(goalId);
      const goalData = res?.id ? res : (res?.data || null);
      if (goalData) {
        setActiveGoalDetails(goalData);
      }
    } catch (err) {
      console.warn('Failed to fetch goal details:', err);
      Alert.alert('Error', err.message || 'Could not load goal details.');
      setActiveGoalId(null);
    } finally {
      setLoadingDetails(false);
    }
  };

  useEffect(() => {
    fetchGoals();
  }, [selectedAccount?.id]);

  useEffect(() => {
    if (activeGoalId) {
      fetchGoalDetails(activeGoalId);
    } else {
      setActiveGoalDetails(null);
    }
  }, [activeGoalId]);

  const onRefresh = () => {
    setRefreshing(true);
    if (activeGoalId) {
      fetchGoalDetails(activeGoalId);
    }
    fetchGoals();
  };

  // Filtered Goals
  const filteredGoals = useMemo(() => {
    if (selectedStatusFilter === 'ACTIVE') {
      return goalsList.filter((g) => g.status === 'IN_PROGRESS' || g.status === 'PAUSED');
    }
    if (selectedStatusFilter === 'ACHIEVED') {
      return goalsList.filter((g) => g.status === 'ACHIEVED');
    }
    return goalsList;
  }, [goalsList, selectedStatusFilter]);

  // Open Wizard
  const handleOpenWizard = () => {
    setFormTitle('');
    setFormTargetAmount('');
    setFormAlreadySaved('');
    setFormTargetMonths('6');
    setFormDescription('');
    setGeneratedAnalysis(null);
    setCustomizedCategoryPlans([]);
    setWizardStep(1);
    setShowWizard(true);
  };

  // Calculate target date helper from months
  const getCalculatedTargetDate = (monthsOffset) => {
    const d = new Date();
    d.setMonth(d.getMonth() + parseInt(monthsOffset, 10));
    return d.toISOString().split('T')[0];
  };

  // Step 1: Submit Form to Analyze Plan
  const handleRunAnalysis = async () => {
    if (!formTitle.trim()) {
      return Alert.alert('Required', 'Please enter a goal title.');
    }
    const amt = parseFloat(formTargetAmount);
    if (isNaN(amt) || amt <= 0) {
      return Alert.alert('Invalid Amount', 'Please enter a valid target amount.');
    }

    const saved = parseFloat(formAlreadySaved) || 0;
    if (saved < 0 || saved > amt) {
      return Alert.alert('Invalid Amount', 'Already saved amount must be between 0 and the target amount.');
    }

    const targetDateStr = getCalculatedTargetDate(formTargetMonths);

    setAnalyzing(true);
    try {
      const res = await api.analyzeSavingsGoal({
        title: formTitle.trim(),
        targetAmount: amt,
        alreadySavedAmount: saved,
        targetDate: targetDateStr,
        description: formDescription.trim(),
        accountId: selectedAccount?.id || null,
      });

      const analysisData = res?.goalParameters ? res : (res?.data || null);
      if (analysisData) {
        setGeneratedAnalysis(analysisData);
        setCustomizedCategoryPlans(
          JSON.parse(JSON.stringify(analysisData.expenditurePlan?.categories || []))
        );
        setWizardStep(2);
      } else {
        Alert.alert('Analysis Failed', 'Could not parse financial analysis results.');
      }
    } catch (err) {
      Alert.alert('Analysis Failed', err.message || 'Could not analyze financial transactions.');
    } finally {
      setAnalyzing(false);
    }
  };

  // Step 2: Accept Plan & Activate Goal
  const handleConfirmAndActivateGoal = async () => {
    if (!generatedAnalysis) return;
    setLoading(true);
    try {
      await api.createGoal({
        title: generatedAnalysis.goalParameters.title,
        targetAmount: generatedAnalysis.goalParameters.targetAmount,
        alreadySavedAmount: generatedAnalysis.goalParameters.alreadySavedAmount,
        targetDate: generatedAnalysis.goalParameters.targetDate,
        notes: generatedAnalysis.goalParameters.description,
        categoryPlans: customizedCategoryPlans,
        analysisSnapshot: generatedAnalysis,
        accountId: selectedAccount?.id || null,
      });

      setShowWizard(false);
      Alert.alert('Goal Activated! 🎯', `Your savings goal "${generatedAnalysis.goalParameters.title}" is now active with your personalized plan.`);
      fetchGoals();
    } catch (err) {
      Alert.alert('Error', err.message || 'Failed to activate savings goal.');
    } finally {
      setLoading(false);
    }
  };

  // Handle Add Contribution
  const handleRecordContribution = async () => {
    if (!activeGoalId) return;
    const amt = parseFloat(contributionAmountText);
    if (isNaN(amt) || amt <= 0) {
      return Alert.alert('Invalid Amount', 'Please enter a valid contribution amount.');
    }

    setSubmittingContribution(true);
    try {
      const res = await api.addGoalContribution(activeGoalId, {
        amount: amt,
        notes: contributionNotes.trim() || 'Savings Contribution',
        accountId: selectedAccount?.id || null,
      });

      setShowContributionModal(false);
      setContributionAmountText('');
      setContributionNotes('');

      const isAchieved = (res?.goal || res?.data?.goal)?.status === 'ACHIEVED';
      if (isAchieved) {
        Alert.alert('Goal Achieved! 🎉', 'Congratulations! You have reached 100% of your savings goal!');
      } else {
        Alert.alert('Contribution Added', `Added ₹${amt.toLocaleString('en-IN')} to your savings goal.`);
      }

      fetchGoalDetails(activeGoalId);
      fetchGoals();
    } catch (err) {
      Alert.alert('Failed', err.message || 'Could not record contribution.');
    } finally {
      setSubmittingContribution(false);
    }
  };

  // Handle Edit Goal
  const handleOpenEditGoal = () => {
    if (!activeGoalDetails) return;
    setEditTitle(activeGoalDetails.name);
    setEditTargetAmount(String(activeGoalDetails.targetAmount));
    setEditTargetDate(activeGoalDetails.targetDate);
    setEditNotes(activeGoalDetails.notes || '');
    setShowEditGoalModal(true);
  };

  const handleSaveEditGoal = async () => {
    const amt = parseFloat(editTargetAmount);
    if (isNaN(amt) || amt <= 0) {
      return Alert.alert('Invalid Amount', 'Please enter a valid target amount.');
    }
    if (!editTitle.trim()) {
      return Alert.alert('Required', 'Please enter a title.');
    }

    setLoading(true);
    try {
      await api.updateGoal(activeGoalId, {
        title: editTitle.trim(),
        targetAmount: amt,
        targetDate: editTargetDate,
        notes: editNotes.trim(),
      });
      setShowEditGoalModal(false);
      Alert.alert('Goal Updated', 'Savings goal parameters updated successfully.');
      fetchGoalDetails(activeGoalId);
      fetchGoals();
    } catch (err) {
      Alert.alert('Error', err.message || 'Failed to update goal.');
    } finally {
      setLoading(false);
    }
  };

  // Handle Pause / Resume Goal
  const handleToggleGoalStatus = async () => {
    if (!activeGoalDetails) return;
    const isPaused = activeGoalDetails.status === 'PAUSED';
    const nextStatus = isPaused ? 'IN_PROGRESS' : 'PAUSED';

    setLoading(true);
    try {
      await api.updateGoalStatus(activeGoalId, nextStatus);
      fetchGoalDetails(activeGoalId);
      fetchGoals();
    } catch (err) {
      Alert.alert('Error', err.message || 'Failed to update status.');
    } finally {
      setLoading(false);
    }
  };

  // Handle Delete Goal
  const handleDeleteGoal = () => {
    Alert.alert(
      'Delete Savings Goal',
      `Are you sure you want to delete "${activeGoalDetails?.name}"? Recorded contributions will be removed.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setLoading(true);
            try {
              await api.deleteGoal(activeGoalId);
              setActiveGoalId(null);
              fetchGoals();
            } catch (err) {
              Alert.alert('Error', err.message || 'Failed to delete goal.');
            } finally {
              setLoading(false);
            }
          },
        },
      ]
    );
  };

  // --- Helper: Status Badge Info ---
  const getStatusBadge = (status, health) => {
    if (status === 'ACHIEVED') {
      return { label: 'Achieved 🎉', bg: 'rgba(124, 58, 237, 0.15)', color: '#7C3AED' };
    }
    if (status === 'PAUSED') {
      return { label: 'Paused', bg: 'rgba(100, 116, 139, 0.15)', color: '#64748B' };
    }
    if (health === 'OVERDUE') {
      return { label: 'Overdue', bg: 'rgba(239, 68, 68, 0.15)', color: '#DC2626' };
    }
    if (health === 'BEHIND_PACE') {
      return { label: 'Falling Behind', bg: 'rgba(239, 68, 68, 0.15)', color: '#DC2626' };
    }
    return { label: 'On Track', bg: 'rgba(16, 185, 129, 0.15)', color: '#059669' };
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.bg }]}>
      {/* Top Header */}
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <View style={styles.headerRow}>
          <TouchableOpacity
            onPress={activeGoalId ? () => setActiveGoalId(null) : onBack}
            style={styles.backBtn}
          >
            <ChevronLeft size={24} color={theme.textPrimary} />
          </TouchableOpacity>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, marginHorizontal: 8 }}>
            <Text style={[styles.headerTitle, { color: theme.textPrimary }]} numberOfLines={1}>
              {activeGoalId ? 'Goal Details' : 'Savings Goals'}
            </Text>
            {!activeGoalId && selectedAccount?.accountName ? (
              <View style={[styles.accountTag, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}>
                <Text style={[styles.accountTagText, { color: theme.textMuted }]} numberOfLines={1}>
                  {selectedAccount.accountName}
                </Text>
              </View>
            ) : null}
          </View>
          {!activeGoalId && (
            <TouchableOpacity
              style={[styles.newGoalBtn, { backgroundColor: theme.primary }]}
              onPress={handleOpenWizard}
            >
              <Plus size={16} color="#FFFFFF" strokeWidth={2.6} />
              <Text style={styles.newGoalBtnText}>New Goal</Text>
            </TouchableOpacity>
          )}
          {activeGoalId && (
            <TouchableOpacity onPress={handleOpenEditGoal} style={styles.editHeaderBtn}>
              <Edit2 size={18} color={theme.textPrimary} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* ========================================================================= */}
      {/* VIEW A: SINGLE GOAL DETAILS */}
      {/* ========================================================================= */}
      {activeGoalId && activeGoalDetails ? (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalVerticalIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.primary} />}
        >
          {/* Goal Overview Card */}
          <View style={[styles.detailHeroCard, { backgroundColor: theme.surface, borderColor: theme.border }, theme.cardShadowSoft]}>
            <View style={styles.detailHeroTop}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.detailGoalTitle, { color: theme.textPrimary }]}>
                  {activeGoalDetails.name}
                </Text>
                {activeGoalDetails.notes ? (
                  <Text style={[styles.detailGoalDesc, { color: theme.textMuted }]}>
                    {activeGoalDetails.notes}
                  </Text>
                ) : null}
              </View>
              {(() => {
                const b = getStatusBadge(activeGoalDetails.status, activeGoalDetails.progress?.healthStatus);
                return (
                  <View style={[styles.statusBadge, { backgroundColor: b.bg }]}>
                    <Text style={[styles.statusBadgeText, { color: b.color }]}>{b.label}</Text>
                  </View>
                );
              })()}
            </View>

            {/* Target vs Saved Numbers */}
            <View style={styles.detailNumbersRow}>
              <View>
                <Text style={[styles.detailNumLabel, { color: theme.textMuted }]}>Target Amount</Text>
                <Text style={[styles.detailNumValue, { color: theme.textPrimary }]}>
                  {formatCurrency(activeGoalDetails.targetAmount)}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[styles.detailNumLabel, { color: theme.textMuted }]}>Saved So Far</Text>
                <Text style={[styles.detailNumValue, { color: theme.accentEmerald || '#10B981' }]}>
                  {formatCurrency(activeGoalDetails.currentAmount)}
                </Text>
              </View>
            </View>

            {/* Progress Bar */}
            <View style={[styles.progressBarTrack, { backgroundColor: theme.borderLight }]}>
              <View
                style={[
                  styles.progressBarFill,
                  {
                    width: `${Math.min(100, activeGoalDetails.progress?.completionPercentage || 0)}%`,
                    backgroundColor: activeGoalDetails.status === 'ACHIEVED'
                      ? '#7C3AED'
                      : (activeGoalDetails.progress?.isDelayed ? '#EF4444' : theme.primary),
                  },
                ]}
              />
            </View>

            <View style={styles.detailProgressSubRow}>
              <Text style={[styles.detailSubText, { color: theme.textMuted }]}>
                {activeGoalDetails.progress?.completionPercentage}% Completed
              </Text>
              <Text style={[styles.detailSubText, { color: theme.textMuted }]}>
                {formatCurrency(activeGoalDetails.progress?.remainingAmount)} Remaining
              </Text>
            </View>

            {/* Quick Metrics Grid */}
            <View style={[styles.metricsGrid, { backgroundColor: theme.surfaceAlt }]}>
              <View style={styles.metricCol}>
                <Clock size={16} color={theme.textMuted} />
                <Text style={[styles.metricLabel, { color: theme.textMuted }]}>Days Left</Text>
                <Text style={[styles.metricVal, { color: theme.textPrimary }]}>
                  {activeGoalDetails.progress?.remainingDays} days
                </Text>
              </View>
              <View style={styles.metricDivider} />
              <View style={styles.metricCol}>
                <Calendar size={16} color={theme.textMuted} />
                <Text style={[styles.metricLabel, { color: theme.textMuted }]}>Target Date</Text>
                <Text style={[styles.metricVal, { color: theme.textPrimary }]}>
                  {new Date(activeGoalDetails.targetDate).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}
                </Text>
              </View>
              <View style={styles.metricDivider} />
              <View style={styles.metricCol}>
                <TrendingUp size={16} color={theme.textMuted} />
                <Text style={[styles.metricLabel, { color: theme.textMuted }]}>Target / Mo</Text>
                <Text style={[styles.metricVal, { color: theme.textPrimary }]}>
                  {formatCurrency(activeGoalDetails.monthlyTargetContribution)}
                </Text>
              </View>
            </View>

            {/* Primary Action: Add Savings */}
            {activeGoalDetails.status !== 'ACHIEVED' && (
              <TouchableOpacity
                style={[styles.addSavingsBtn, { backgroundColor: theme.primary }]}
                onPress={() => {
                  setContributionAmountText('');
                  setContributionNotes('');
                  setShowContributionModal(true);
                }}
              >
                <Plus size={18} color="#FFFFFF" strokeWidth={2.6} />
                <Text style={styles.addSavingsBtnText}>Add Savings Contribution</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Section 2: Personalized Expenditure Plan Tracking */}
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
              Personalized Expenditure Plan
            </Text>
          </View>

          {activeGoalDetails.categoryPlans && activeGoalDetails.categoryPlans.length > 0 ? (
            <View style={[styles.planCard, { backgroundColor: theme.surface, borderColor: theme.border }, theme.cardShadowSoft]}>
              <Text style={[styles.planCardSub, { color: theme.textMuted }]}>
                Tracking current month expenditure against recommended monthly spending limits:
              </Text>

              {activeGoalDetails.categoryPlans.map((cp) => {
                const isOver = cp.planStatus === 'EXCEEDED';
                const isWarn = cp.planStatus === 'WARNING';
                return (
                  <View key={cp.id} style={[styles.planRow, { borderBottomColor: theme.borderLight }]}>
                    <View style={styles.planRowLeft}>
                      <View style={[styles.catIconDot, { backgroundColor: cp.categoryColor || theme.primary }]} />
                      <View>
                        <Text style={[styles.planCatName, { color: theme.textPrimary }]}>
                          {cp.categoryName}
                        </Text>
                        <Text style={[styles.planCatSub, { color: theme.textMuted }]}>
                          Recommended: {formatCurrency(cp.recommendedAmount)} / month {cp.adjustmentAmount > 0 ? `(Cut ₹${cp.adjustmentAmount})` : ''}
                        </Text>
                      </View>
                    </View>

                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={[styles.planSpentVal, { color: isOver ? '#DC2626' : (isWarn ? '#D97706' : theme.textPrimary) }]}>
                        {formatCurrency(cp.currentMonthSpent)} spent
                      </Text>
                      <View style={[
                        styles.planStatusPill,
                        {
                          backgroundColor: isOver
                            ? 'rgba(239, 68, 68, 0.12)'
                            : (isWarn ? 'rgba(245, 158, 11, 0.12)' : 'rgba(16, 185, 129, 0.12)'),
                        },
                      ]}>
                        <Text style={[
                          styles.planStatusPillText,
                          { color: isOver ? '#DC2626' : (isWarn ? '#D97706' : '#059669') },
                        ]}>
                          {isOver ? 'Exceeded' : (isWarn ? 'Near Limit' : 'On Track')}
                        </Text>
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          ) : (
            <View style={[styles.emptySectionCard, { backgroundColor: theme.surfaceAlt }]}>
              <Info size={20} color={theme.textMuted} />
              <Text style={[styles.emptySectionText, { color: theme.textMuted }]}>
                No category expenditure recommendations attached to this goal.
              </Text>
            </View>
          )}

          {/* Section 3: Contribution History */}
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>
              Contribution History ({activeGoalDetails.contributions?.length || 0})
            </Text>
          </View>

          {activeGoalDetails.contributions && activeGoalDetails.contributions.length > 0 ? (
            <View style={[styles.contributionsCard, { backgroundColor: theme.surface, borderColor: theme.border }, theme.cardShadowSoft]}>
              {activeGoalDetails.contributions.map((c) => (
                <View key={c.id} style={[styles.contribRow, { borderBottomColor: theme.borderLight }]}>
                  <View>
                    <Text style={[styles.contribNotes, { color: theme.textPrimary }]}>
                      {c.notes || 'Savings Contribution'}
                    </Text>
                    <Text style={[styles.contribDate, { color: theme.textMuted }]}>
                      {new Date(c.contributionDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </Text>
                  </View>
                  <Text style={[styles.contribAmt, { color: theme.accentEmerald || '#10B981' }]}>
                    +{formatCurrency(c.amount)}
                  </Text>
                </View>
              ))}
            </View>
          ) : (
            <View style={[styles.emptySectionCard, { backgroundColor: theme.surfaceAlt }]}>
              <Text style={[styles.emptySectionText, { color: theme.textMuted }]}>
                No contributions recorded yet. Record your first deposit above.
              </Text>
            </View>
          )}

          {/* Bottom Actions: Pause / Delete */}
          <View style={styles.goalDetailActionsRow}>
            {activeGoalDetails.status !== 'ACHIEVED' && (
              <TouchableOpacity
                style={[styles.outlineActionBtn, { borderColor: theme.border }]}
                onPress={handleToggleGoalStatus}
              >
                {activeGoalDetails.status === 'PAUSED' ? (
                  <>
                    <PlayCircle size={16} color={theme.primary} />
                    <Text style={[styles.outlineActionBtnText, { color: theme.primary }]}>Resume Goal</Text>
                  </>
                ) : (
                  <>
                    <PauseCircle size={16} color={theme.textMuted} />
                    <Text style={[styles.outlineActionBtnText, { color: theme.textMuted }]}>Pause Goal</Text>
                  </>
                )}
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={[styles.outlineActionBtn, { borderColor: 'rgba(239, 68, 68, 0.3)' }]}
              onPress={handleDeleteGoal}
            >
              <Trash2 size={16} color="#EF4444" />
              <Text style={[styles.outlineActionBtnText, { color: '#EF4444' }]}>Delete Goal</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      ) : null}

      {/* ========================================================================= */}
      {/* VIEW B: GOALS DASHBOARD (LIST & SUMMARY) */}
      {/* ========================================================================= */}
      {!activeGoalId && (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.primary} />}
        >
          {/* Overall Summary Card */}
          <View style={[styles.summaryCard, { backgroundColor: theme.surface, borderColor: theme.border }, theme.cardShadowSoft]}>
            <View style={styles.summaryTop}>
              <View>
                <Text style={[styles.summaryLabel, { color: theme.textMuted }]}>Total Savings Target</Text>
                <Text style={[styles.summaryTotalAmount, { color: theme.textPrimary }]}>
                  {formatCurrency(goalsSummary?.totalTargetAmount || 0)}
                </Text>
              </View>
              <View style={[styles.utilizationPill, { backgroundColor: 'rgba(67, 97, 238, 0.12)' }]}>
                <Text style={[styles.utilizationText, { color: theme.primary }]}>
                  {goalsSummary?.overallProgressPercentage || 0}% Achieved
                </Text>
              </View>
            </View>

            {/* Overall Progress Bar */}
            <View style={[styles.progressBarTrack, { backgroundColor: theme.borderLight }]}>
              <View
                style={[
                  styles.progressBarFill,
                  {
                    width: `${Math.min(100, goalsSummary?.overallProgressPercentage || 0)}%`,
                    backgroundColor: theme.primary,
                  },
                ]}
              />
            </View>

            <View style={styles.summaryStatsRow}>
              <View style={styles.statCol}>
                <Text style={[styles.statLabel, { color: theme.textMuted }]}>Accumulated</Text>
                <Text style={[styles.statValue, { color: theme.accentEmerald || '#10B981' }]}>
                  {formatCurrency(goalsSummary?.totalAccumulatedSavings || 0)}
                </Text>
              </View>
              <View style={styles.statDivider} />
              <View style={styles.statCol}>
                <Text style={[styles.statLabel, { color: theme.textMuted }]}>Remaining</Text>
                <Text style={[styles.statValue, { color: theme.textPrimary }]}>
                  {formatCurrency(goalsSummary?.totalRemainingAmount || 0)}
                </Text>
              </View>
              <View style={styles.statDivider} />
              <View style={styles.statCol}>
                <Text style={[styles.statLabel, { color: theme.textMuted }]}>Active Goals</Text>
                <Text style={[styles.statValue, { color: theme.textPrimary }]}>
                  {goalsSummary?.activeGoals || 0}
                </Text>
              </View>
            </View>
          </View>

          {/* Status Filter Tabs */}
          <View style={[styles.filterBar, { backgroundColor: theme.surfaceAlt }]}>
            {['ALL', 'ACTIVE', 'ACHIEVED'].map((filterKey) => {
              const isSelected = selectedStatusFilter === filterKey;
              return (
                <TouchableOpacity
                  key={filterKey}
                  onPress={() => setSelectedStatusFilter(filterKey)}
                  style={[styles.filterTab, isSelected && { backgroundColor: theme.surface }, isSelected && theme.cardShadowSoft]}
                >
                  <Text style={[styles.filterTabText, { color: isSelected ? theme.primary : theme.textMuted }]}>
                    {filterKey === 'ALL' ? 'All Goals' : filterKey.charAt(0) + filterKey.slice(1).toLowerCase()}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Goal Cards List */}
          {filteredGoals.length === 0 ? (
            <View style={[styles.emptyCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <Target size={44} color={theme.textMuted} />
              <Text style={[styles.emptyTitle, { color: theme.textPrimary }]}>No Savings Goals Yet</Text>
              <Text style={[styles.emptySub, { color: theme.textMuted }]}>
                Create a goal and Finora will analyze your financial history to build a personalized savings plan.
              </Text>
              <TouchableOpacity
                style={[styles.emptyActionBtn, { backgroundColor: theme.primary }]}
                onPress={handleOpenWizard}
              >
                <Plus size={16} color="#FFFFFF" strokeWidth={2.5} />
                <Text style={styles.emptyActionBtnText}>Create Savings Goal</Text>
              </TouchableOpacity>
            </View>
          ) : (
            filteredGoals.map((g) => {
              const b = getStatusBadge(g.status, g.progress?.healthStatus);
              return (
                <TouchableOpacity
                  key={g.id}
                  style={[styles.goalCard, { backgroundColor: theme.surface, borderColor: theme.border }, theme.cardShadowSoft]}
                  onPress={() => setActiveGoalId(g.id)}
                  activeOpacity={0.8}
                >
                  <View style={styles.goalCardTop}>
                    <View style={styles.goalTitleWrap}>
                      <View style={[styles.goalIconCircle, { backgroundColor: 'rgba(67, 97, 238, 0.12)' }]}>
                        <Target size={18} color={theme.primary} strokeWidth={2.4} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.goalCardName, { color: theme.textPrimary }]} numberOfLines={1}>
                          {g.name}
                        </Text>
                        <Text style={[styles.goalTargetDateSub, { color: theme.textMuted }]}>
                          Target: {new Date(g.targetDate).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })} ({g.progress?.remainingDays}d left)
                        </Text>
                      </View>
                    </View>

                    <View style={[styles.statusBadge, { backgroundColor: b.bg }]}>
                      <Text style={[styles.statusBadgeText, { color: b.color }]}>{b.label}</Text>
                    </View>
                  </View>

                  {/* Progress Bar */}
                  <View style={[styles.catProgressTrack, { backgroundColor: theme.borderLight }]}>
                    <View
                      style={[
                        styles.catProgressFill,
                        {
                          width: `${Math.min(100, g.progress?.completionPercentage || 0)}%`,
                          backgroundColor: g.status === 'ACHIEVED'
                            ? '#7C3AED'
                            : (g.progress?.isDelayed ? '#EF4444' : theme.primary),
                        },
                      ]}
                    />
                  </View>

                  {/* Numbers Row */}
                  <View style={styles.goalNumbersRow}>
                    <Text style={[styles.goalNumbersText, { color: theme.textPrimary }]}>
                      Saved: <Text style={{ fontWeight: '700' }}>{formatCurrency(g.currentAmount)}</Text>
                    </Text>
                    <Text style={[styles.goalNumbersText, { color: theme.textPrimary }]}>
                      Goal: <Text style={{ fontWeight: '700' }}>{formatCurrency(g.targetAmount)}</Text>
                    </Text>
                    <Text style={[styles.goalNumbersText, { color: theme.textMuted }]}>
                      {g.progress?.completionPercentage}%
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </ScrollView>
      )}

      {/* ========================================================================= */}
      {/* CREATION WIZARD MODAL (STEP 1: INPUT, STEP 2: PLAN SUMMARY & CONFIRMATION) */}
      {/* ========================================================================= */}
      <Modal visible={showWizard} animationType="slide" transparent onRequestClose={() => setShowWizard(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1 }}
          keyboardVerticalOffset={Platform.OS === 'android' ? 0 : 0}
        >
          <View style={styles.modalOverlay}>
            <View style={[styles.wizardSheet, { backgroundColor: theme.surface }]}>
              {/* Modal Header */}
              <View style={styles.modalHeader}>
                <View>
                  <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>
                    {wizardStep === 1 ? 'New Savings Goal' : 'Your Personalized Plan'}
                  </Text>
                  <Text style={[styles.modalSub, { color: theme.textMuted }]}>
                    {wizardStep === 1 ? 'Step 1 of 2: Goal Details' : 'Step 2 of 2: Plan & Expenditure Review'}
                  </Text>
                </View>
                <TouchableOpacity onPress={() => setShowWizard(false)} style={styles.closeBtn}>
                  <X size={22} color={theme.textPrimary} />
                </TouchableOpacity>
              </View>

              {/* Step 1: Input Form */}
              {wizardStep === 1 && (
                <ScrollView
                  style={{ flex: 1 }}
                  contentContainerStyle={{ paddingBottom: 60, flexGrow: 1 }}
                  showsVerticalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                >
                  <View style={{ width: '100%' }}>
                <Text style={[styles.inputLabel, { color: theme.textPrimary }]}>Goal Title *</Text>
                <TextInput
                  style={[styles.textInput, { color: theme.textPrimary, borderColor: theme.border, backgroundColor: theme.inputBg }]}
                  placeholder="e.g. New Laptop, Emergency Fund"
                  placeholderTextColor={theme.textMuted}
                  value={formTitle}
                  onChangeText={setFormTitle}
                />

                <Text style={[styles.inputLabel, { color: theme.textPrimary, marginTop: 12 }]}>Target Amount (₹) *</Text>
                <View style={styles.inputWrap}>
                  <Text style={[styles.currencyPrefix, { color: theme.textPrimary }]}>₹</Text>
                  <TextInput
                    style={[styles.amountInput, { color: theme.textPrimary, borderColor: theme.border, backgroundColor: theme.inputBg }]}
                    placeholder="50,000"
                    placeholderTextColor={theme.textMuted}
                    keyboardType="numeric"
                    value={formTargetAmount}
                    onChangeText={setFormTargetAmount}
                  />
                </View>

                <Text style={[styles.inputLabel, { color: theme.textPrimary, marginTop: 12 }]}>Already Saved Amount (Optional)</Text>
                <View style={styles.inputWrap}>
                  <Text style={[styles.currencyPrefix, { color: theme.textPrimary }]}>₹</Text>
                  <TextInput
                    style={[styles.amountInput, { color: theme.textPrimary, borderColor: theme.border, backgroundColor: theme.inputBg }]}
                    placeholder="0"
                    placeholderTextColor={theme.textMuted}
                    keyboardType="numeric"
                    value={formAlreadySaved}
                    onChangeText={setFormAlreadySaved}
                  />
                </View>

                <Text style={[styles.inputLabel, { color: theme.textPrimary, marginTop: 12 }]}>Target Timeline</Text>
                <View style={styles.timelineRow}>
                  {[
                    { label: '3 Mo', months: '3' },
                    { label: '6 Mo', months: '6' },
                    { label: '1 Year', months: '12' },
                    { label: '2 Years', months: '24' },
                  ].map((t) => {
                    const isSelected = formTargetMonths === t.months;
                    return (
                      <TouchableOpacity
                        key={t.months}
                        onPress={() => setFormTargetMonths(t.months)}
                        style={[
                          styles.timelinePill,
                          { borderColor: theme.border, backgroundColor: theme.surfaceAlt },
                          isSelected && { borderColor: theme.primary, backgroundColor: 'rgba(67, 97, 238, 0.12)' },
                        ]}
                      >
                        <Text style={[styles.timelinePillText, { color: isSelected ? theme.primary : theme.textPrimary }]}>
                          {t.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={[styles.inputLabel, { color: theme.textPrimary, marginTop: 12 }]}>Notes / Description (Optional)</Text>
                <TextInput
                  style={[styles.textInput, { height: 60, color: theme.textPrimary, borderColor: theme.border, backgroundColor: theme.inputBg }]}
                  placeholder="Additional details..."
                  placeholderTextColor={theme.textMuted}
                  multiline
                  value={formDescription}
                  onChangeText={setFormDescription}
                />

                <TouchableOpacity
                  style={[styles.primaryActionBtn, { backgroundColor: theme.primary, marginTop: 20, marginBottom: 20 }]}
                  onPress={handleRunAnalysis}
                  disabled={analyzing}
                >
                  {analyzing ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <Sparkles size={18} color="#FFFFFF" strokeWidth={2.4} />
                      <Text style={styles.primaryActionBtnText}>Analyze & Generate Plan</Text>
                    </>
                  )}
                </TouchableOpacity>
                  </View>
               </ScrollView>
             )}

            {/* Step 2: Plan Summary & Category Expenditure Plan */}
            {wizardStep === 2 && generatedAnalysis && (
              <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingBottom: 50 }}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                {/* Feasibility Alert Banner */}
                {(() => {
                  const feas = generatedAnalysis.savingsPlan.feasibility;
                  let bg = 'rgba(16, 185, 129, 0.12)';
                  let border = 'rgba(16, 185, 129, 0.3)';
                  let color = '#059669';
                  let title = 'Goal is Achievable! 🎯';

                  if (feas === 'STRETCH_ACHIEVABLE') {
                    bg = 'rgba(245, 158, 11, 0.12)';
                    border = 'rgba(245, 158, 11, 0.3)';
                    color = '#D97706';
                    title = 'Achievable with Spending Adjustments';
                  } else if (feas === 'UNREALISTIC') {
                    bg = 'rgba(239, 68, 68, 0.12)';
                    border = 'rgba(239, 68, 68, 0.3)';
                    color = '#DC2626';
                    title = 'Goal is Unrealistic with Current Cash Flow';
                  }

                  return (
                    <View style={[styles.feasibilityBanner, { backgroundColor: bg, borderColor: border }]}>
                      <Text style={[styles.feasibilityTitle, { color }]}>{title}</Text>
                      <Text style={[styles.feasibilityMsg, { color: theme.textPrimary }]}>
                        {generatedAnalysis.savingsPlan.feasibilityExplanation}
                      </Text>
                    </View>
                  );
                })()}

                {/* Key Numbers Row */}
                <View style={[styles.planMetricsRow, { backgroundColor: theme.surfaceAlt }]}>
                  <View style={styles.planMetricCol}>
                    <Text style={[styles.planMetricLabel, { color: theme.textMuted }]}>Required / Month</Text>
                    <Text style={[styles.planMetricVal, { color: theme.primary }]}>
                      {formatCurrency(generatedAnalysis.savingsPlan.requiredMonthlySavings)}
                    </Text>
                  </View>
                  <View style={styles.metricDivider} />
                  <View style={styles.planMetricCol}>
                    <Text style={[styles.planMetricLabel, { color: theme.textMuted }]}>Required / Week</Text>
                    <Text style={[styles.planMetricVal, { color: theme.textPrimary }]}>
                      {formatCurrency(generatedAnalysis.savingsPlan.requiredWeeklySavings)}
                    </Text>
                  </View>
                  <View style={styles.metricDivider} />
                  <View style={styles.planMetricCol}>
                    <Text style={[styles.planMetricLabel, { color: theme.textMuted }]}>Available / Month</Text>
                    <Text style={[styles.planMetricVal, { color: theme.accentEmerald || '#10B981' }]}>
                      {formatCurrency(generatedAnalysis.financialSnapshot.netAvailableSurplus)}
                    </Text>
                  </View>
                </View>

                {/* Limited Data Notice */}
                {generatedAnalysis.financialSnapshot.isLimitedData && (
                  <View style={[styles.limitedNotice, { backgroundColor: 'rgba(245, 158, 11, 0.08)' }]}>
                    <Info size={14} color="#D97706" />
                    <Text style={[styles.limitedNoticeText, { color: theme.textPrimary }]}>
                      {generatedAnalysis.financialSnapshot.dataNotice}
                    </Text>
                  </View>
                )}

                {/* Category Expenditure Recommendations */}
                <Text style={[styles.categorySectionTitle, { color: theme.textPrimary }]}>
                  Recommended Category Expenditure
                </Text>
                <Text style={[styles.categorySectionSub, { color: theme.textMuted }]}>
                  Finora suggests reducing discretionary spending while preserving essentials:
                </Text>

                {customizedCategoryPlans.map((cp, idx) => {
                  return (
                    <View key={cp.categoryId} style={[styles.wizardCatRow, { borderColor: theme.border, backgroundColor: theme.surfaceAlt }]}>
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text style={[styles.wizardCatName, { color: theme.textPrimary }]}>{cp.categoryName}</Text>
                          <View style={[styles.essentialTag, { backgroundColor: cp.isEssential ? 'rgba(59, 130, 246, 0.1)' : 'rgba(244, 63, 94, 0.1)' }]}>
                            <Text style={[styles.essentialTagText, { color: cp.isEssential ? '#3B82F6' : '#F43F5E' }]}>
                              {cp.isEssential ? 'Essential' : 'Discretionary'}
                            </Text>
                          </View>
                        </View>
                        <Text style={[styles.wizardCatHist, { color: theme.textMuted }]}>
                          Past Average: {formatCurrency(cp.historicalAverage)} / month
                        </Text>
                      </View>

                      {/* Recommended Display */}
                      <View style={styles.wizardAmtInputWrap}>
                        <Text style={[styles.rupeeSmall, { color: theme.textMuted }]}>Rec:</Text>
                        <View style={[styles.wizardAmtDisplay, { borderColor: theme.border, backgroundColor: theme.surfaceAlt }]}>
                          <Text style={[styles.wizardAmtDisplayText, { color: theme.textPrimary }]}>
                            {formatCurrency(Math.round(cp.recommendedAmount))}
                          </Text>
                        </View>
                      </View>
                    </View>
                  );
                })}

                {/* Actions */}
                <View style={styles.wizardBtnRow}>
                  <TouchableOpacity
                    style={[styles.secondaryBtn, { borderColor: theme.border }]}
                    onPress={() => setWizardStep(1)}
                  >
                    <Text style={[styles.secondaryBtnText, { color: theme.textPrimary }]}>Back</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[styles.primaryActionBtn, { flex: 1, backgroundColor: theme.primary }]}
                    onPress={handleConfirmAndActivateGoal}
                  >
                    <Check size={18} color="#FFFFFF" strokeWidth={2.4} />
                    <Text style={styles.primaryActionBtnText}>Accept Plan & Activate</Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            )}
          </View>
        </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ========================================================================= */}
      {/* ADD SAVINGS MODAL */}
      {/* ========================================================================= */}
      <Modal visible={showContributionModal} animationType="fade" transparent onRequestClose={() => setShowContributionModal(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1 }}
        >
          <View style={styles.centerModalOverlay}>
            <View style={[styles.modalCard, { backgroundColor: theme.surface }]}>
              <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>Add Savings Contribution</Text>
              <Text style={[styles.modalSub, { color: theme.textMuted, marginBottom: 16 }]}>
                Record actual savings deposit towards {activeGoalDetails?.name}.
              </Text>

              <Text style={[styles.inputLabel, { color: theme.textPrimary }]}>Amount (₹) *</Text>
              <View style={styles.inputWrap}>
                <Text style={[styles.currencyPrefix, { color: theme.textPrimary }]}>₹</Text>
                <TextInput
                  style={[styles.amountInput, { color: theme.textPrimary, borderColor: theme.border, backgroundColor: theme.inputBg }]}
                  placeholder="2,500"
                  placeholderTextColor={theme.textMuted}
                  keyboardType="numeric"
                  value={contributionAmountText}
                  onChangeText={setContributionAmountText}
                />
              </View>

              <Text style={[styles.inputLabel, { color: theme.textPrimary, marginTop: 12 }]}>Note / Source (Optional)</Text>
              <TextInput
                style={[styles.textInput, { color: theme.textPrimary, borderColor: theme.border, backgroundColor: theme.inputBg }]}
                placeholder="e.g. November salary deposit"
                placeholderTextColor={theme.textMuted}
                value={contributionNotes}
                onChangeText={setContributionNotes}
              />

              <View style={[styles.wizardBtnRow, { marginTop: 20 }]}>
                <TouchableOpacity
                  style={[styles.secondaryBtn, { borderColor: theme.border }]}
                  onPress={() => setShowContributionModal(false)}
                >
                  <Text style={[styles.secondaryBtnText, { color: theme.textPrimary }]}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.primaryActionBtn, { flex: 1, backgroundColor: theme.primary }]}
                  onPress={handleRecordContribution}
                  disabled={submittingContribution}
                >
                  {submittingContribution ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.primaryActionBtnText}>Record Savings</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ========================================================================= */}
      {/* EDIT GOAL MODAL */}
      {/* ========================================================================= */}
      <Modal visible={showEditGoalModal} animationType="fade" transparent onRequestClose={() => setShowEditGoalModal(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1 }}
        >
          <View style={styles.centerModalOverlay}>
            <View style={[styles.modalCard, { backgroundColor: theme.surface }]}>
              <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>Edit Savings Goal</Text>
              <Text style={[styles.modalSub, { color: theme.textMuted, marginBottom: 14 }]}>
                Update goal parameters. Changing targets will recalculate plan requirements.
              </Text>

              <Text style={[styles.inputLabel, { color: theme.textPrimary }]}>Goal Title</Text>
              <TextInput
                style={[styles.textInput, { color: theme.textPrimary, borderColor: theme.border, backgroundColor: theme.inputBg }]}
                value={editTitle}
                onChangeText={setEditTitle}
              />

              <Text style={[styles.inputLabel, { color: theme.textPrimary, marginTop: 12 }]}>Target Amount (₹)</Text>
              <View style={styles.inputWrap}>
                <Text style={[styles.currencyPrefix, { color: theme.textPrimary }]}>₹</Text>
                <TextInput
                  style={[styles.amountInput, { color: theme.textPrimary, borderColor: theme.border, backgroundColor: theme.inputBg }]}
                  keyboardType="numeric"
                  value={editTargetAmount}
                  onChangeText={setEditTargetAmount}
                />
              </View>

              <View style={[styles.wizardBtnRow, { marginTop: 20 }]}>
                <TouchableOpacity
                  style={[styles.secondaryBtn, { borderColor: theme.border }]}
                  onPress={() => setShowEditGoalModal(false)}
                >
                  <Text style={[styles.secondaryBtnText, { color: theme.textPrimary }]}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.primaryActionBtn, { flex: 1, backgroundColor: theme.primary }]}
                  onPress={handleSaveEditGoal}
                >
                  <Text style={styles.primaryActionBtnText}>Save Changes</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10, borderBottomWidth: 1 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backBtn: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '800' },
  newGoalBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14 },
  newGoalBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 12 },
  editHeaderBtn: { padding: 6 },
  scrollContent: { paddingHorizontal: 16, paddingBottom: 100, paddingTop: 12 },

  // Summary Card
  summaryCard: { padding: 16, borderRadius: 20, borderWidth: 1, marginBottom: 14 },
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

  // Filter Bar
  filterBar: { flexDirection: 'row', padding: 4, borderRadius: 14, marginBottom: 14 },
  filterTab: { flex: 1, paddingVertical: 6, alignItems: 'center', borderRadius: 10 },
  filterTabText: { fontSize: 12, fontWeight: '700' },

  // Empty State
  emptyCard: { padding: 32, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center', marginTop: 20 },
  emptyTitle: { fontSize: 16, fontWeight: '800', marginTop: 12, marginBottom: 6 },
  emptySub: { fontSize: 12, textAlign: 'center', lineHeight: 18, marginBottom: 18, paddingHorizontal: 16 },
  emptyActionBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 14 },
  emptyActionBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },

  // Goal Card
  goalCard: { padding: 16, borderRadius: 18, borderWidth: 1, marginBottom: 12 },
  goalCardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 12 },
  goalTitleWrap: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  goalIconCircle: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  goalCardName: { fontSize: 15, fontWeight: '800' },
  goalTargetDateSub: { fontSize: 11, marginTop: 2 },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  statusBadgeText: { fontSize: 10, fontWeight: '800' },
  catProgressTrack: { height: 6, borderRadius: 3, overflow: 'hidden', marginBottom: 10 },
  catProgressFill: { height: '100%', borderRadius: 3 },
  goalNumbersRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  goalNumbersText: { fontSize: 11 },

  // Details Hero Card
  detailHeroCard: { padding: 18, borderRadius: 20, borderWidth: 1, marginBottom: 16 },
  detailHeroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14 },
  detailGoalTitle: { fontSize: 20, fontWeight: '800' },
  detailGoalDesc: { fontSize: 12, marginTop: 4, lineHeight: 16 },
  detailNumbersRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  detailNumLabel: { fontSize: 11, fontWeight: '600', textTransform: 'uppercase' },
  detailNumValue: { fontSize: 20, fontWeight: '800', marginTop: 2 },
  detailProgressSubRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 },
  detailSubText: { fontSize: 11, fontWeight: '600' },
  metricsGrid: { flexDirection: 'row', padding: 12, borderRadius: 14, marginTop: 14, alignItems: 'center', justifyContent: 'space-between' },
  metricCol: { flex: 1, alignItems: 'center', gap: 2 },
  metricLabel: { fontSize: 10, fontWeight: '600' },
  metricVal: { fontSize: 12, fontWeight: '800' },
  metricDivider: { width: 1, height: 28, backgroundColor: '#CBD5E1' },
  addSavingsBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12, borderRadius: 14, marginTop: 14 },
  addSavingsBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },

  // Plan Card
  sectionHeaderRow: { marginTop: 10, marginBottom: 8 },
  sectionTitle: { fontSize: 16, fontWeight: '800' },
  planCard: { padding: 16, borderRadius: 18, borderWidth: 1, marginBottom: 14 },
  planCardSub: { fontSize: 11, lineHeight: 16, marginBottom: 12 },
  planRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1 },
  planRowLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  catIconDot: { width: 10, height: 10, borderRadius: 5 },
  planCatName: { fontSize: 13, fontWeight: '700' },
  planCatSub: { fontSize: 10, marginTop: 1 },
  planSpentVal: { fontSize: 12, fontWeight: '700' },
  planStatusPill: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, marginTop: 2 },
  planStatusPillText: { fontSize: 9, fontWeight: '800' },

  // Contributions Card
  contributionsCard: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 18, borderWidth: 1, marginBottom: 14 },
  contribRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1 },
  contribNotes: { fontSize: 13, fontWeight: '700' },
  contribDate: { fontSize: 10, marginTop: 2 },
  contribAmt: { fontSize: 14, fontWeight: '800' },
  emptySectionCard: { padding: 16, borderRadius: 14, alignItems: 'center', gap: 6, marginBottom: 14 },
  emptySectionText: { fontSize: 11, textAlign: 'center' },
  goalDetailActionsRow: { flexDirection: 'row', gap: 10, marginTop: 4, marginBottom: 30 },
  outlineActionBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: 14, borderWidth: 1 },
  outlineActionBtnText: { fontSize: 12, fontWeight: '700' },

  // Wizard Sheet
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  wizardSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: Platform.OS === 'ios' ? 30 : 16,
    flex: 1,
    marginTop: Platform.OS === 'ios' ? 60 : 40,
    overflow: 'hidden',
  },
  closeBtn: { padding: 4 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  modalTitle: { fontSize: 18, fontWeight: '800' },
  modalSub: { fontSize: 11, marginTop: 2 },
  inputLabel: { fontSize: 12, fontWeight: '700', marginBottom: 6 },
  textInput: { height: 44, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, fontSize: 13 },
  inputWrap: { flexDirection: 'row', alignItems: 'center', borderRadius: 12, borderWidth: 1, borderColor: '#E2E8F0', overflow: 'hidden' },
  currencyPrefix: { paddingHorizontal: 12, fontSize: 16, fontWeight: '700' },
  amountInput: { flex: 1, height: 44, paddingHorizontal: 8, fontSize: 14, fontWeight: '700' },
  timelineRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  timelinePill: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 10, borderWidth: 1 },
  timelinePillText: { fontSize: 12, fontWeight: '700' },
  primaryActionBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12, borderRadius: 14 },
  primaryActionBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },
  secondaryBtn: { paddingVertical: 12, paddingHorizontal: 16, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  secondaryBtnText: { fontSize: 13, fontWeight: '700' },

  // Wizard Step 2
  feasibilityBanner: { padding: 12, borderRadius: 14, borderWidth: 1, marginBottom: 12 },
  feasibilityTitle: { fontSize: 13, fontWeight: '800', marginBottom: 2 },
  feasibilityMsg: { fontSize: 11, lineHeight: 16 },
  planMetricsRow: { flexDirection: 'row', padding: 12, borderRadius: 14, marginBottom: 12 },
  planMetricCol: { flex: 1, alignItems: 'center' },
  planMetricLabel: { fontSize: 10, fontWeight: '600' },
  planMetricVal: { fontSize: 13, fontWeight: '800', marginTop: 2 },
  limitedNotice: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 8, borderRadius: 10, marginBottom: 12 },
  limitedNoticeText: { fontSize: 10, flex: 1 },
  categorySectionTitle: { fontSize: 14, fontWeight: '800', marginTop: 4 },
  categorySectionSub: { fontSize: 11, lineHeight: 15, marginBottom: 10 },
  wizardCatRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 10, borderRadius: 12, borderWidth: 1, marginBottom: 8 },
  wizardCatName: { fontSize: 12, fontWeight: '800' },
  essentialTag: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  essentialTagText: { fontSize: 9, fontWeight: '800' },
  wizardCatHist: { fontSize: 10, marginTop: 2 },
  wizardAmtInputWrap: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  rupeeSmall: { fontSize: 12, fontWeight: '700' },
  wizardAmtInput: {
    minWidth: 84,
    height: 38,
    borderRadius: 8,
    borderWidth: 1,
    textAlign: 'center',
    textAlignVertical: 'center',
    paddingVertical: 0,
    paddingHorizontal: 8,
    fontSize: 13,
    fontWeight: '700',
    includeFontPadding: false,
  },
  wizardAmtDisplay: {
    minWidth: 90,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wizardAmtDisplayText: {
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  wizardBtnRow: { flexDirection: 'row', gap: 10, marginTop: 14, marginBottom: 24 },

  // Modal Card (Edit / Contribution)
  centerModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  modalCard: { padding: 20, borderRadius: 20, borderWidth: 1, borderColor: '#E2E8F0' },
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
