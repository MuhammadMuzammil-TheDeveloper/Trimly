import { ui } from '../../theme/luxury';
import React from 'react';
import {
  View,
  Text,
  Image,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';

import { Feedback, readState } from '../../components/ui/Feedback';
import Colors from '../../constants/Colors';
import useBarberAppointments from '../../hooks/useBarberAppointments';
import { appointmentAction, isOverdue, getServicesText, getDuration } from '../../utils/barberSchedule';
import BarberHeader from '../../components/Barber/BarberHeader';
import { offPeakDeadlineFromStart, respondByText } from '../../utils/respondBy';
import RiskBadge from '../../components/Barber/RiskBadge';
import { t } from '../../utils/barberText';

export { isOverdue };

const ACTIONS = {
  review: { icon: 'checkmark', label: 'Review request' },
  start: { icon: 'play', label: 'Start Service' },
  continue: { icon: 'play', label: 'Continue Service' },
};

const STATUS = {
  PENDING: {
    label: 'Pending',
    bg: '#FCEBDD',
    border: '#F2C9A5',
    color: '#C2661F',
  },
  PENDING_BARBER_APPROVAL: {
    label: 'Pending',
    bg: '#FCEBDD',
    border: '#F2C9A5',
    color: '#C2661F',
  },
  ACCEPTED: {
    label: 'Awaiting payment',
    bg: '#FDF4D9',
    border: '#EBD9A0',
    color: '#8A6A12',
  },
  PENDING_CUSTOMER: {
    label: 'Awaiting customer',
    bg: '#FDF4D9',
    border: '#EBD9A0',
    color: '#8A6A12',
  },
  PENDING_CUSTOMER_RESCHEDULE: {
    label: 'Reschedule requested',
    bg: '#FDF4D9',
    border: '#EBD9A0',
    color: '#8A6A12',
  },
  CONFIRMED: {
    label: 'Confirmed',
    bg: '#E6F3EA',
    border: '#B9DCC5',
    color: '#2F7A4D',
  },
  IN_PROGRESS: {
    label: 'In progress',
    bg: '#EAF0F8',
    border: '#C5D4EA',
    color: '#3B63A0',
  },
  COMPLETED: {
    label: 'Completed',
    bg: '#EAF0F8',
    border: '#C5D4EA',
    color: '#3B63A0',
  },
  REJECTED: {
    label: 'Rejected',
    bg: '#FCEAEA',
    border: '#F2D8D8',
    color: '#B33A3A',
  },
  CANCELLED: {
    label: 'Cancelled',
    bg: '#FCEAEA',
    border: '#F2D8D8',
    color: '#B33A3A',
  },
};

// A confirmed visit whose start time has passed and that nobody started yet.
const OVERDUE = { label: 'Overdue', bg: '#FBE9E9', border: '#F2D8D8', color: '#B33A3A' };

const formatWhen = (value) => {
  if (!value) return 'Time unavailable';

  const d = new Date(value);

  if (Number.isNaN(d.getTime())) return 'Time unavailable';

  const now = new Date();

  const startOfDay = (x) =>
    new Date(x.getFullYear(), x.getMonth(), x.getDate());

  const diffDays = Math.round(
    (startOfDay(d) - startOfDay(now)) / 86400000
  );

  let h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  const period = h >= 12 ? 'PM' : 'AM';

  h = h % 12 || 12;

  const time = `${h}:${m} ${period}`;

  let day;

  if (diffDays === 0) day = 'Today';
  else if (diffDays === 1) day = 'Tomorrow';
  else if (diffDays === -1) day = 'Yesterday';
  else {
    day = d.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    });
  }

  return `${day}, ${time}`;
};

export default function BarberAppointmentsScreen({ navigation }) {
  const {
    loading, actionId, error, unknown, fetchAppointments, tab, setTab,
    refreshing, onRefresh, upcoming, completed, list, openDetails, openAction,
  } = useBarberAppointments(navigation);
  const blocking = loading && !refreshing;
  const state = readState({ loading: blocking, error, empty: !list.length,
    keepData: !unknown && !blocking && !!list.length });

  /* --------------------------- pieces ------------------------------ */

  const StatusPill = ({ status, overdue }) => {
    const s = overdue ? OVERDUE : STATUS[status] || STATUS.PENDING;

    return (
      <View
        style={[
          styles.pill,
          {
            backgroundColor: s.bg,
            borderColor: s.border,
          },
        ]}
      >
        <Text style={[styles.pillText, { color: s.color }]}>
          {t(s.label)}
        </Text>
      </View>
    );
  };

  const ActionButton = ({ item }) => {
    const busy = actionId === item._id;
    const config = ACTIONS[appointmentAction(item.status)];
    if (!config) return null;

    return (
      <TouchableOpacity
        style={[styles.primaryButton, busy && styles.disabled]}
        onPress={() => openAction(item)}
        disabled={busy}
        activeOpacity={0.85}
      >
        {busy ? (
          <ActivityIndicator size="small" color={Colors.primary} />
        ) : (
          <>
            <Ionicons
              name={config.icon}
              size={15}
              color={Colors.primary}
            />
            <Text style={styles.primaryButtonText}>
              {t(config.label)}
            </Text>
          </>
        )}
      </TouchableOpacity>
    );
  };

  const AppointmentCard = ({ item }) => {
    const appointmentId = item._id || item.id;

    return (
      <View style={styles.card}>
        <View style={styles.cardTop}>
          {item.customer?.profilePhoto ? (
            <Image
              source={{ uri: item.customer.profilePhoto }}
              style={styles.avatar}
            />
          ) : (
            <View style={[styles.avatar, styles.avatarFallback]}>
              <Ionicons
                name="person"
                size={20}
                color={Colors.textMuted}
              />
            </View>
          )}

          <View style={styles.cardInfo}>
            <Text style={styles.customerName} numberOfLines={1}>
              {item.customer?.name || 'Customer'}
            </Text>

            <Text style={styles.serviceName} numberOfLines={2}>
              {getServicesText(item)}
            </Text>

            <RiskBadge booking={item} status={item.status} style={{ marginTop: 6 }} />
          </View>

          <StatusPill status={item.status} overdue={isOverdue(item)} />
        </View>

        <View style={styles.timeBox}>
          <Ionicons
            name="time-outline"
            size={16}
            color={Colors.textGold}
          />

          <Text style={styles.timeText}>
            {formatWhen(item.startTime)}
          </Text>

          <View style={styles.timeDot} />

          <Text style={styles.durationText}>
            {getDuration(item)} min
          </Text>
        </View>

        {item.status === 'PENDING_BARBER_APPROVAL' && (
          <Text style={styles.respondByNote}>
            {t('Off-peak request. Respond before {time}.', { time: respondByText(offPeakDeadlineFromStart(new Date(item.startTime).getTime())) || t('the visit (1 hour earlier)') })}
          </Text>
        )}

        {isOverdue(item) && (
          <Text style={styles.overdueNote}>
            {t('Start it or mark a no-show. It is closed as a no-show after 3 hours.')}
          </Text>
        )}

        <View style={styles.actions}>
          <ActionButton item={item} />

          <TouchableOpacity
            style={[
              styles.secondaryButton,
              ![
                'PENDING',
                'PENDING_BARBER_APPROVAL',
                'CONFIRMED',
                'IN_PROGRESS',
              ].includes(item.status) && styles.fullWidthButton,
            ]}
            onPress={() => openDetails(appointmentId)}
            activeOpacity={0.8}
          >
            <Text style={styles.secondaryButtonText}>
              {t('Details')}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  /* ---------------------------- UI --------------------------------- */

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar
        barStyle="light-content"
        backgroundColor={Colors.primary}
      />

      {/* Header */}
      <BarberHeader navigation={navigation} />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={Colors.secondary}
            colors={[Colors.secondary]}
          />
        }
      >
        {/* Title */}
        <Text style={styles.title}>{t('Appointments')}</Text>

        <Text style={styles.subtitle}>
          {t('Manage your client bookings')}
        </Text>

        {/* Tabs */}
        <View style={styles.tabs}>
          <TouchableOpacity
            style={[
              styles.tab,
              tab === 'upcoming' && styles.tabActive,
            ]}
            onPress={() => setTab('upcoming')}
            activeOpacity={0.85}
          >
            <Text
              style={[
                styles.tabText,
                tab === 'upcoming' && styles.tabTextActive,
              ]}
            >
              {t('Upcoming')}{unknown ? '' : ` (${upcoming.length})`}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.tab,
              tab === 'completed' && styles.tabActive,
            ]}
            onPress={() => setTab('completed')}
            activeOpacity={0.85}
          >
            <Text
              style={[
                styles.tabText,
                tab === 'completed' && styles.tabTextActive,
              ]}
            >
              {t('Completed')}{unknown ? '' : ` (${completed.length})`}
            </Text>
          </TouchableOpacity>
        </View>

        {/* List */}
        {state === 'loading' ? (
          <Feedback state="loading" color={Colors.secondary} styles={{ container: { marginVertical: 60 } }} />
        ) : state === 'error' ? (
          <Feedback state="error" message={error} action={t('Try again')}
            title={t('Appointments could not be loaded')}
            icon={<MaterialCommunityIcons name="cloud-alert" size={30} color={Colors.error} />}
            onAction={fetchAppointments}
            styles={{ container: styles.emptyCard, title: styles.emptyTitle,
              message: styles.emptySub, button: styles.retryButton, label: styles.retryText }} />
        ) : state === 'empty' ? (
          <Feedback state="empty" styles={{ container: styles.emptyCard, title: styles.emptyTitle, message: styles.emptySub }}
            icon={<MaterialCommunityIcons name={tab === 'upcoming' ? 'calendar-blank-outline' : 'check-circle-outline'}
              size={30} color={Colors.textMuted} />}
            title={tab === 'upcoming' ? t('No upcoming appointments') : t('No completed appointments yet')}
            message={tab === 'upcoming' ? t('New bookings from your clients will appear here.') : t('Finished services will be listed here.')} />
        ) : (
          <>
          {state === 'stale' && (
            <TouchableOpacity style={styles.staleNotice} onPress={() => fetchAppointments()} accessibilityRole="button"
              accessibilityLabel={`Not refreshed: ${error}. Try again`}>
              <Text style={styles.staleText}>{t('Not refreshed: {error}. Try again', { error })}</Text>
            </TouchableOpacity>
          )}
          {list.map((item) => (
            <AppointmentCard
              key={item._id || item.id}
              item={item}
            />
          ))}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

const styles = StyleSheet.create({
  respondByNote: { color: Colors.textSecondary, fontSize: 12, marginTop: 8 },
  overdueNote: { color: '#B33A3A', fontSize: 12, marginTop: 8 },
  safeArea: {
    flex: 1,
    backgroundColor: Colors.primary,
  },

  retryButton: { minWidth: 120, marginTop: 14, paddingHorizontal: 20, ...ui.action },
  retryText: {
    color: Colors.accent,
    fontSize: 14,
    fontWeight: '800',
  },
  staleNotice: {
    minHeight: 44,
    justifyContent: 'center',
    marginBottom: 8,
  },
  staleText: {
    color: '#B33A3A',
    fontSize: 12,
  },

  header: {
    height: 56,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderDark,
    ...ui.glass,
  },

  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  brandTitle: {
    color: Colors.white,
    fontSize: 20,
    fontWeight: '700',
    marginLeft: 7,
    fontFamily: 'serif',
  },

  brandDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: Colors.accent,
    marginLeft: 5,
  },

  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  roleBadge: {
    backgroundColor: Colors.surfaceDark,
    borderWidth: 1,
    borderColor: Colors.borderDark,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    marginRight: 10,
  },

  roleBadgeText: {
    color: Colors.accent,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.6,
  },

  headerAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.surfaceDark,
    borderWidth: 1,
    borderColor: Colors.borderDark,
    alignItems: 'center',
    justifyContent: 'center',
  },

  scrollView: { flex: 1, ...ui.canvas },

  scrollContent: {
    paddingHorizontal: 14,
    paddingTop: 18,
    paddingBottom: 30,
  },

  title: {
    color: Colors.text,
    fontSize: 28,
    fontWeight: '700',
    fontFamily: 'serif',
  },

  subtitle: {
    color: Colors.textSecondary,
    fontSize: 13,
    marginTop: 4,
    marginBottom: 18,
  },

  tabs: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 4,
    marginBottom: 18,
    ...ui.card,
  },

  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    borderRadius: 10,
  },

  tabActive: {
    backgroundColor: Colors.accent,
  },

  tabText: {
    color: Colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },

  tabTextActive: {
    color: Colors.primary,
    fontWeight: '800',
  },

  card: { borderWidth: 1, borderColor: Colors.border, padding: 14, marginBottom: 14, elevation: 2, ...ui.card },

  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1.5,
    borderColor: Colors.border,
  },

  avatarFallback: {
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },

  cardInfo: {
    flex: 1,
    marginLeft: 12,
    marginRight: 8,
  },

  customerName: {
    color: Colors.text,
    fontSize: 16,
    fontWeight: '700',
    fontFamily: 'serif',
  },

  serviceName: {
    color: Colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },

  timeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    paddingHorizontal: 12,
    marginTop: 14,
    marginBottom: 12,
    ...ui.ticket,
  },

  timeText: {
    color: Colors.text,
    fontSize: 13,
    fontWeight: '800',
    marginLeft: 8,
  },

  timeDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.textMuted,
    marginHorizontal: 9,
  },

  durationText: {
    color: Colors.textSecondary,
    fontSize: 12,
  },

  actions: {
    flexDirection: 'row',
    gap: 10,
  },

  primaryButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.accent,
    paddingVertical: 13,
    gap: 7,
    borderRadius: ui.radius.pill,
    minHeight: ui.minTouchSize,
    justifyContent: "center",
  },

  primaryButtonText: {
    color: Colors.primary,
    fontSize: 13,
    fontWeight: '800',
  },

  secondaryButton: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingVertical: 13,
    borderRadius: ui.radius.pill,
    minHeight: ui.minTouchSize,
    justifyContent: "center",
  },

  fullWidthButton: {
    flex: 1,
  },

  secondaryButtonText: {
    color: Colors.text,
    fontSize: 13,
    fontWeight: '700',
  },

  disabled: {
    opacity: 0.6,
  },

  pill: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },

  pillText: {
    fontSize: 10,
    fontWeight: '700',
  },

  emptyCard: { borderWidth: 1, borderColor: Colors.border, padding: 28, alignItems: 'center', ...ui.card },

  emptyTitle: {
    color: Colors.text,
    fontSize: 14,
    fontWeight: '700',
    marginTop: 10,
  },

  emptySub: {
    color: Colors.textSecondary,
    fontSize: 12,
    marginTop: 4,
    textAlign: 'center',
    lineHeight: 18,
  },
});
