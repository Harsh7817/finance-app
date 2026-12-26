import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  RefreshControl,
  LayoutAnimation,
  Platform,
  UIManager,
  ActivityIndicator,
} from 'react-native';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Zap,
  ShoppingBag,
  Coffee,
  DollarSign,
  ChevronDown,
  ChevronUp,
  Check,
  Plus,
} from 'lucide-react-native';
import WalleyHeader from '../components/WalleyHeader';
import WalleyCard from '../components/WalleyCard';
import FeaturedActions from '../components/FeaturedActions';
import { formatCurrency } from '../theme';
import { api } from '../api';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

export default function HomeScreen({
  theme,
  isDark,
  onToggleTheme,
  userName = 'Arya Wijaya',
  balance = 1200.82,
  selectedAccount = null,
  accounts = [],
  onSelectAccount,
  transactions = [],
  onNavigate,
  onSwitchAccount,
  onPressAddTx,
  onPressUploadCsv,
  onPressSetBudget,
  onPressSetGoal,
  onRefresh,
  refreshing = false,
}) {
  const [showAllTransactions, setShowAllTransactions] = useState(false);
  const [isAccountsExpanded, setIsAccountsExpanded] = useState(false);
  const scrollViewRef = useRef(null);
  const transactionsYRef = useRef(0);

  const scrollToTransactions = () => {
    scrollViewRef.current?.scrollTo({
      y: transactionsYRef.current,
      animated: true,
    });
  };

  const displayBalance = selectedAccount?.cachedBalance !== undefined
    ? Number(selectedAccount.cachedBalance)
    : balance;

  const [localAccounts, setLocalAccounts] = useState(accounts || []);
  const [accountTxList, setAccountTxList] = useState(null);
  const [loadingAccountTxs, setLoadingAccountTxs] = useState(false);

  const fetchAccounts = async () => {
    try {
      const fresh = await api.getAccounts();
      if (Array.isArray(fresh) && fresh.length > 0) {
        setLocalAccounts(fresh);
      }
    } catch (err) {
      console.warn('Failed to load accounts in HomeScreen:', err);
    }
  };

  const loadAccountTransactions = async (accId) => {
    if (!accId) return;
    setLoadingAccountTxs(true);
    try {
      const res = await api.getTransactions(`?accountId=${accId}&limit=100`);
      const list = Array.isArray(res)
        ? res
        : (Array.isArray(res?.items) ? res.items : (Array.isArray(res?.transactions) ? res.transactions : []));
      setAccountTxList(list);
    } catch (err) {
      console.warn('Failed to load transactions for account:', err);
    } finally {
      setLoadingAccountTxs(false);
    }
  };

  useEffect(() => {
    fetchAccounts();
  }, []);

  useEffect(() => {
    if (Array.isArray(accounts) && accounts.length > 0) {
      setLocalAccounts(accounts);
    }
  }, [accounts]);

  // When selectedAccount changes, immediately load its transactions
  useEffect(() => {
    if (selectedAccount?.id) {
      loadAccountTransactions(selectedAccount.id);
    } else {
      setAccountTxList(null);
    }
  }, [selectedAccount?.id]);

  const allAccountsList = useMemo(() => {
    const map = new Map();
    // Add selectedAccount first if exists
    if (selectedAccount?.id) {
      map.set(selectedAccount.id, selectedAccount);
    }
    // Add localAccounts
    if (Array.isArray(localAccounts)) {
      localAccounts.forEach((acc) => {
        if (acc?.id) map.set(acc.id, { ...(map.get(acc.id) || {}), ...acc });
      });
    }
    // Add accounts prop
    if (Array.isArray(accounts)) {
      accounts.forEach((acc) => {
        if (acc?.id) map.set(acc.id, { ...(map.get(acc.id) || {}), ...acc });
      });
    }
    const list = Array.from(map.values());
    return list.length > 0 ? list : (selectedAccount ? [selectedAccount] : []);
  }, [localAccounts, accounts, selectedAccount]);

  const formatCardNumber = (acc) => {
    if (acc?.accountNumber) {
      const digits = String(acc.accountNumber).replace(/\D/g, '');
      const last4 = digits.slice(-4) || '2880';
      return `•••• •••• •••• ${last4}`;
    }
    if (acc?.accountMask) {
      const digits = String(acc.accountMask).replace(/\D/g, '');
      const last4 = digits.slice(-4) || '2880';
      return `•••• •••• •••• ${last4}`;
    }
    return '•••• •••• •••• 2880';
  };

  const configureSmoothTransition = () => {
    LayoutAnimation.configureNext({
      duration: 320,
      create: {
        type: LayoutAnimation.Types.easeInEaseOut,
        property: LayoutAnimation.Properties.opacity,
      },
      update: {
        type: LayoutAnimation.Types.easeInEaseOut,
      },
      delete: {
        type: LayoutAnimation.Types.easeInEaseOut,
        property: LayoutAnimation.Properties.opacity,
      },
    });
  };

  const handleToggleAccounts = () => {
    configureSmoothTransition();
    setIsAccountsExpanded((prev) => {
      const next = !prev;
      if (next) {
        fetchAccounts();
      }
      return next;
    });
  };

  const handleSelectAccountCard = (acc) => {
    configureSmoothTransition();
    setIsAccountsExpanded(false);
    if (onSelectAccount) {
      onSelectAccount(acc);
    }
    if (acc?.id) {
      loadAccountTransactions(acc.id);
    }
  };

  const activeAccountId = selectedAccount?.id;

  // Filter transactions to strictly match the selected account
  const currentAccountTxs = useMemo(() => {
    // 1. If fresh transactions loaded specifically for this account, use them
    if (accountTxList !== null) {
      return accountTxList;
    }
    // 2. Otherwise filter the transactions prop from App.js to only this active account
    if (Array.isArray(transactions) && transactions.length > 0) {
      if (!activeAccountId) return transactions;
      return transactions.filter(
        (tx) => tx.accountId === activeAccountId || tx.account?.id === activeAccountId
      );
    }
    return [];
  }, [accountTxList, transactions, activeAccountId]);

  const displayedTransactions = showAllTransactions ? currentAccountTxs : currentAccountTxs.slice(0, 4);

  return (
    <View style={[styles.container, { backgroundColor: theme.bg }]}>
      <WalleyHeader
        theme={theme}
        isDark={isDark}
        onToggleTheme={onToggleTheme}
        onPressNotifications={() => onNavigate('notifications')}
        onSwitchAccount={onSwitchAccount}
        selectedAccount={selectedAccount}
      />

      <ScrollView
        ref={scrollViewRef}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              fetchAccounts();
              if (selectedAccount?.id) {
                loadAccountTransactions(selectedAccount.id);
              }
              if (onRefresh) onRefresh();
            }}
            tintColor={theme.primary}
          />
        }
      >
        {/* WALLEY CARDS SECTION */}
        {!isAccountsExpanded ? (
          /* COLLAPSED VIEW: Single Selected Account Card */
          <View style={styles.cardSectionWrap}>
            <WalleyCard
              theme={theme}
              balance={displayBalance}
              cardHolder={selectedAccount?.accountName || userName}
              cardNumber={formatCardNumber(selectedAccount)}
              expiry="11/28"
              variant="blue"
              accountName={selectedAccount?.accountName || 'Primary Account'}
              institutionName={selectedAccount?.institutionName || 'Citi Bank'}
              accountType={selectedAccount?.accountType || 'SAVINGS'}
              onPress={handleToggleAccounts}
              onViewTransactions={scrollToTransactions}
            />

            {allAccountsList.length > 1 && (
              <TouchableOpacity
                style={[styles.tapHintRow, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}
                onPress={handleToggleAccounts}
                activeOpacity={0.7}
              >
                <Text style={[styles.tapHintText, { color: theme.textMuted }]}>
                  {allAccountsList.length} accounts linked • Tap card to view all
                </Text>
                <ChevronDown size={14} color={theme.textMuted} />
              </TouchableOpacity>
            )}
          </View>
        ) : (
          /* EXPANDED VIEW: All Accounts in Vertical Order */
          <View style={styles.expandedSectionWrap}>
            {/* Expanded Header */}
            <View style={styles.expandedHeaderRow}>
              <View style={styles.expandedTitleWrap}>
                <Text style={[styles.expandedTitle, { color: theme.textPrimary }]}>
                  All Accounts
                </Text>
                <View style={[styles.accountsCountPill, { backgroundColor: 'rgba(67, 97, 238, 0.12)' }]}>
                  <Text style={[styles.accountsCountText, { color: theme.primary }]}>
                    {allAccountsList.length}
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                style={[styles.collapseBtn, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}
                onPress={handleToggleAccounts}
                activeOpacity={0.7}
              >
                <ChevronUp size={15} color={theme.textPrimary} />
                <Text style={[styles.collapseBtnText, { color: theme.textPrimary }]}>Collapse</Text>
              </TouchableOpacity>
            </View>

            <Text style={[styles.expandedSubtitle, { color: theme.textMuted }]}>
              Tap any account card to switch your active account:
            </Text>

            {/* Vertical Stack of Cards */}
            <View style={styles.verticalCardsStack}>
              {allAccountsList.map((acc, index) => {
                const isSelected = selectedAccount ? acc.id === selectedAccount.id : index === 0;
                const variants = ['blue', 'purple', 'cyan', 'dark'];
                const variant = variants[index % variants.length];

                return (
                  <View key={acc.id || `acc_${index}`} style={styles.verticalCardItem}>
                    <WalleyCard
                      theme={theme}
                      balance={acc.cachedBalance !== undefined ? Number(acc.cachedBalance) : 0}
                      cardHolder={acc.accountName || userName}
                      cardNumber={formatCardNumber(acc)}
                      expiry="11/28"
                      variant={variant}
                      accountName={acc.accountName || `Account ${index + 1}`}
                      institutionName={acc.institutionName || 'Bank'}
                      accountType={acc.accountType || 'SAVINGS'}
                      onPress={() => handleSelectAccountCard(acc)}
                      onViewTransactions={scrollToTransactions}
                    />

                    {isSelected && (
                      <View style={[styles.activeAccountPill, { backgroundColor: '#10B981' }]}>
                        <Check size={12} color="#FFFFFF" strokeWidth={3} />
                        <Text style={styles.activeAccountPillText}>Active</Text>
                      </View>
                    )}
                  </View>
                );
              })}
            </View>

            {/* Add New Account Button */}
            <TouchableOpacity
              style={[styles.addAccountBtn, { borderColor: theme.border, backgroundColor: theme.surface }]}
              onPress={() => onNavigate('selectAccount')}
              activeOpacity={0.8}
            >
              <Plus size={18} color={theme.primary} />
              <Text style={[styles.addAccountBtnText, { color: theme.primary }]}>
                Link Another Bank Account
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Featured Actions Grid (Add Transaction, Upload CSV, Budget, Goal) — Hidden when accounts are expanded */}
        {!isAccountsExpanded && (
          <FeaturedActions
            theme={theme}
            onPressAddTx={onPressAddTx}
            onPressUploadCsv={onPressUploadCsv}
            onPressSetBudget={onPressSetBudget}
            onPressSetGoal={onPressSetGoal}
          />
        )}

        {/* Transactions Section — Hidden when accounts are expanded */}
        {!isAccountsExpanded && (
          <View
            style={styles.activitySection}
            onLayout={(event) => {
              transactionsYRef.current = event.nativeEvent.layout.y;
            }}
          >
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <Text style={[styles.sectionTitle, { color: theme.textPrimary }]}>Transactions</Text>
                {selectedAccount?.accountName ? (
                  <View style={[styles.accountTag, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}>
                    <Text style={[styles.accountTagText, { color: theme.textMuted }]} numberOfLines={1}>
                      {selectedAccount.accountName}
                    </Text>
                  </View>
                ) : null}
              </View>
              <TouchableOpacity onPress={() => setShowAllTransactions((prev) => !prev)}>
                <Text style={[styles.seeAllLink, { color: theme.primary }]}>
                  {showAllTransactions ? 'Show less' : 'See all'}
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.txList}>
              {loadingAccountTxs ? (
                <View style={[styles.txRow, { backgroundColor: theme.surface, borderColor: theme.border, justifyContent: 'center', paddingVertical: 24, gap: 10 }]}>
                  <ActivityIndicator size="small" color={theme.primary} />
                  <Text style={{ color: theme.textMuted, fontSize: 13, fontWeight: '500' }}>
                    Loading transactions...
                  </Text>
                </View>
              ) : displayedTransactions.length === 0 ? (
                <View style={[styles.txRow, { backgroundColor: theme.surface, borderColor: theme.border, justifyContent: 'center', paddingVertical: 24, flexDirection: 'column', gap: 4 }]}>
                  <Text style={{ color: theme.textPrimary, fontSize: 13, fontWeight: '700', textAlign: 'center' }}>
                    No transactions recorded
                  </Text>
                  <Text style={{ color: theme.textMuted, fontSize: 12, fontWeight: '500', textAlign: 'center' }}>
                    {selectedAccount?.accountName
                      ? `No transactions for ${selectedAccount.accountName}`
                      : 'Add a transaction or import CSV to get started'}
                  </Text>
                </View>
              ) : (
                displayedTransactions.map((tx, idx) => {
                  const isCredit = tx.type === 'CREDIT';
                  return (
                    <View
                      key={tx.id || idx}
                      style={[
                        styles.txRow,
                        {
                          backgroundColor: theme.surface,
                          borderColor: theme.border,
                        },
                        theme.cardShadowSoft,
                      ]}
                    >
                      <View
                        style={[
                          styles.txIconBox,
                          {
                            backgroundColor: isCredit
                              ? 'rgba(16, 185, 129, 0.12)'
                              : 'rgba(67, 97, 238, 0.12)',
                          },
                        ]}
                      >
                        {isCredit ? (
                          <ArrowDownLeft size={20} color={theme.accentEmerald} strokeWidth={2.4} />
                        ) : (
                          <ArrowUpRight size={20} color={theme.primary} strokeWidth={2.4} />
                        )}
                      </View>

                      <View style={styles.txDetails}>
                        <Text style={[styles.txTitle, { color: theme.textPrimary }]} numberOfLines={1}>
                          {tx.merchantName || 'Payment'}
                        </Text>
                        <Text style={[styles.txCategory, { color: theme.textMuted }]}>
                          {tx.category?.name || tx.category || 'Expenditure'} • {tx.date || (tx.transactionAt ? new Date(tx.transactionAt).toLocaleDateString() : 'Recent')}
                        </Text>
                      </View>

                      <Text
                        style={[
                          styles.txAmount,
                          {
                            color: isCredit ? theme.accentEmerald : theme.textPrimary,
                          },
                        ]}
                      >
                        {isCredit ? '+' : '-'}{formatCurrency(tx.amount)}
                      </Text>
                    </View>
                  );
                })
              )}
            </View>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 28,
  },
  activitySection: {
    paddingHorizontal: 20,
    marginTop: 16,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  sectionTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  accountTag: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 8,
    borderWidth: 1,
    maxWidth: 150,
  },
  accountTagText: {
    fontSize: 11,
    fontWeight: '600',
  },
  seeAllLink: {
    fontSize: 13,
    fontWeight: '700',
  },
  txList: {
    gap: 10,
  },
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  txIconBox: {
    width: 44,
    height: 44,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  txDetails: {
    flex: 1,
    marginLeft: 14,
    marginRight: 8,
  },
  txTitle: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 2,
  },
  txCategory: {
    fontSize: 12,
  },
  txAmount: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.2,
  },

  // Card Section & Expandable Transition Styles
  cardSectionWrap: {
    marginBottom: 4,
  },
  tapHintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    alignSelf: 'center',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
    marginTop: -2,
    marginBottom: 8,
  },
  tapHintText: {
    fontSize: 12,
    fontWeight: '600',
  },
  expandedSectionWrap: {
    paddingHorizontal: 20,
    marginTop: 8,
    marginBottom: 10,
  },
  expandedHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  expandedTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  expandedTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  accountsCountPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  accountsCountText: {
    fontSize: 12,
    fontWeight: '800',
  },
  collapseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
  },
  collapseBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  expandedSubtitle: {
    fontSize: 12,
    marginBottom: 8,
  },
  verticalCardsStack: {
    gap: 4,
  },
  verticalCardItem: {
    position: 'relative',
    alignItems: 'center',
  },
  activeAccountPill: {
    position: 'absolute',
    top: 24,
    right: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    zIndex: 10,
    elevation: 5,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3,
  },
  activeAccountPillText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  addAccountBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: 'dashed',
    marginTop: 10,
    marginBottom: 6,
  },
  addAccountBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
});
