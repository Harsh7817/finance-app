import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import {
  ChevronLeft,
  Bell,
  AlertTriangle,
  AlertOctagon,
  CheckCircle,
  Info,
  Check,
  ChevronRight,
  Target,
  Sparkles,
} from 'lucide-react-native';
import { api } from '../api';
import { formatCurrency } from '../theme';

export default function NotificationsScreen({
  theme,
  onNavigate,
  onBack,
  onOpenBudgetCategory,
  onOpenGoal,
  selectedAccount = null,
}) {
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  const fetchNotifications = async () => {
    setLoading(true);
    try {
      const res = await api.getNotifications(selectedAccount?.id || null);
      if (res?.notifications) {
        let list = Array.isArray(res.notifications) ? res.notifications : [];
        if (selectedAccount?.id) {
          list = list.filter((n) => {
            const nAccId = n.accountId || n.payload?.accountId;
            return !nAccId || nAccId === selectedAccount.id;
          });
        }
        setNotifications(list);
        setUnreadCount(list.filter((n) => !n.isRead).length);
      } else {
        setNotifications([]);
        setUnreadCount(0);
      }
    } catch (err) {
      console.warn('Failed to fetch notifications:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    fetchNotifications();
  }, [selectedAccount?.id]);

  const onRefresh = () => {
    setRefreshing(true);
    fetchNotifications();
  };

  const handleMarkAsRead = async (notif) => {
    if (notif.isRead) return;
    try {
      await api.markNotificationRead(notif.id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === notif.id ? { ...n, isRead: true } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch (err) {}
  };

  const handleMarkAllRead = async () => {
    try {
      await api.markAllNotificationsRead(selectedAccount?.id || null);
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch (err) {}
  };

  const handleNotificationPress = async (item) => {
    await handleMarkAsRead(item);

    // If budget notification, navigate to Budget management
    if (item.notificationType === 'BUDGET_WARNING' || item.notificationType === 'BUDGET_BREACH') {
      const categoryId = item.payload?.categoryId;
      if (onOpenBudgetCategory) {
        onOpenBudgetCategory(categoryId);
      } else if (onNavigate) {
        onNavigate('budget');
      }
      return;
    }

    // If goal notification, navigate to Savings Goals
    if (item.notificationType?.startsWith('GOAL_') || item.payload?.goalId) {
      const goalId = item.payload?.goalId;
      if (onOpenGoal) {
        onOpenGoal(goalId);
      } else if (onNavigate) {
        onNavigate('savingsGoals');
      }
      return;
    }
  };

  const renderIcon = (type) => {
    switch (type) {
      case 'BUDGET_BREACH':
      case 'GOAL_FALLING_BEHIND':
        return <AlertOctagon size={20} color="#EF4444" strokeWidth={2.4} />;
      case 'BUDGET_WARNING':
      case 'GOAL_SPENDING_WARNING':
      case 'GOAL_DEADLINE_APPROACHING':
        return <AlertTriangle size={20} color="#F59E0B" strokeWidth={2.4} />;
      case 'GOAL_ACHIEVED':
      case 'GOAL_MILESTONE':
        return <Sparkles size={20} color="#7C3AED" strokeWidth={2.4} />;
      case 'GOAL_ACTIVATED':
        return <Target size={20} color={theme.primary} strokeWidth={2.4} />;
      default:
        return <Bell size={20} color={theme.primary} strokeWidth={2.4} />;
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.bg }]}>
      {/* Header */}
      <View style={[styles.header, { borderBottomColor: theme.border }]}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={onBack} style={styles.backBtn}>
            <ChevronLeft size={24} color={theme.textPrimary} />
          </TouchableOpacity>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, marginLeft: 8 }}>
            <Text style={[styles.headerTitle, { color: theme.textPrimary }]}>Notifications</Text>
            {selectedAccount?.accountName ? (
              <View style={[styles.accountTag, { backgroundColor: theme.surfaceAlt, borderColor: theme.border }]}>
                <Text style={[styles.accountTagText, { color: theme.textMuted }]} numberOfLines={1}>
                  {selectedAccount.accountName}
                </Text>
              </View>
            ) : null}
          </View>
          {unreadCount > 0 ? (
            <TouchableOpacity onPress={handleMarkAllRead} style={styles.markAllBtn}>
              <Check size={14} color={theme.primary} />
              <Text style={[styles.markAllText, { color: theme.primary }]}>Mark all read</Text>
            </TouchableOpacity>
          ) : (
            <View style={{ width: 40 }} />
          )}
        </View>
      </View>

      <FlatList
        data={notifications}
        keyExtractor={(item) => item.id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={theme.primary} />}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Bell size={40} color={theme.textMuted} />
            <Text style={[styles.emptyTitle, { color: theme.textPrimary }]}>No Notifications</Text>
            <Text style={[styles.emptySub, { color: theme.textMuted }]}>
              You have no alerts at this time. You will receive notifications when you reach or exceed your monthly category budgets.
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const isBreach = item.notificationType === 'BUDGET_BREACH';
          const isWarning = item.notificationType === 'BUDGET_WARNING';

          let iconBg = 'rgba(67, 97, 238, 0.12)';
          if (isBreach) iconBg = 'rgba(239, 68, 68, 0.12)';
          else if (isWarning) iconBg = 'rgba(245, 158, 11, 0.12)';

          const timeStr = item.createdAt
            ? new Date(item.createdAt).toLocaleDateString('en-IN', {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })
            : '';

          return (
            <TouchableOpacity
              onPress={() => handleNotificationPress(item)}
              style={[
                styles.notifCard,
                { backgroundColor: theme.surface, borderColor: theme.border },
                !item.isRead && { backgroundColor: theme.surfaceAlt, borderColor: theme.primary },
                theme.cardShadowSoft,
              ]}
              activeOpacity={0.8}
            >
              <View style={[styles.iconWrap, { backgroundColor: iconBg }]}>
                {renderIcon(item.notificationType)}
              </View>

              <View style={styles.contentWrap}>
                <View style={styles.topLine}>
                  <Text style={[styles.notifTitle, { color: theme.textPrimary }]} numberOfLines={1}>
                    {item.title}
                  </Text>
                  {!item.isRead && <View style={[styles.unreadDot, { backgroundColor: theme.primary }]} />}
                </View>

                <Text style={[styles.notifMsg, { color: theme.textMuted }]}>{item.message}</Text>
                <Text style={[styles.timeText, { color: theme.textMuted }]}>{timeStr}</Text>
              </View>

              {(isBreach || isWarning) && (
                <ChevronRight size={16} color={theme.textMuted} style={{ marginLeft: 6 }} />
              )}
            </TouchableOpacity>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, borderBottomWidth: 1 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backBtn: { padding: 4 },
  headerTitle: { fontSize: 18, fontWeight: '800' },
  accountTag: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
    maxWidth: 120,
  },
  accountTagText: {
    fontSize: 11,
    fontWeight: '700',
  },
  markAllBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  markAllText: { fontSize: 12, fontWeight: '700' },
  listContent: { padding: 16, paddingBottom: 60 },
  notifCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 10,
  },
  iconWrap: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  contentWrap: { flex: 1 },
  topLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 },
  notifTitle: { fontSize: 14, fontWeight: '800' },
  unreadDot: { width: 8, height: 8, borderRadius: 4 },
  notifMsg: { fontSize: 12, lineHeight: 17, marginBottom: 4 },
  timeText: { fontSize: 10 },
  emptyContainer: { alignItems: 'center', justifyContent: 'center', paddingVertical: 60, paddingHorizontal: 20 },
  emptyTitle: { fontSize: 16, fontWeight: '700', marginTop: 12, marginBottom: 4 },
  emptySub: { fontSize: 12, textAlign: 'center', lineHeight: 17 },
});

