import React, { useEffect, useState } from 'react';
import { useNavigation } from '@react-navigation/native';
import {
  View,
  Text,
  Image,
  ScrollView,
  StyleSheet,
  Pressable,
  StatusBar,
  Modal,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Ionicons,
  MaterialCommunityIcons,
} from '@expo/vector-icons';

import Rewards, { pointsText, bonusText } from './Rewards';
import useLoyalty from '../../../hooks/useLoyalty';
import ReviewList from '../../../components/shared/ReviewList';
import { accountOf } from '../../../utils/bookingUtils';
import useAuthStore from '../../../store/useAuthStore';
import useNotificationStore from '../../../store/useNotificationStore';
import { useThemedStyles } from '../../../theme/useTheme';
import useMotionEnabled from '../../../hooks/useMotionEnabled';
import { toast } from '../../../utils/toast';

// Loyalty notices already opened. A remounted profile must not open one again.
const openedNotices = new WeakSet();

const pressedStyle = (base, down) => ({ pressed }) => [base, pressed && down];

function MenuRow({ icon, title, onPress, danger, status }) {
  const s = useThemedStyles(makeStyles);
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={pressedStyle(s.row, s.pressed)}>
      <Ionicons name={icon} size={21} color={danger ? s.danger.color : s.label.color} />
      <Text style={[s.label, danger && s.danger]}>{title}</Text>
      {!!status && <Text style={s.status}>{status}</Text>}
      <Ionicons name="chevron-forward" size={18} color={s.status.color} />
    </Pressable>
  );
}

function Portrait({ uri, initials }) {
  const s = useThemedStyles(makeStyles);
  const [failed, setFailed] = useState(null);
  return (
    <View accessible={false} style={s.portrait}>
      {uri && failed !== uri ? (
        <Image source={{ uri }} style={StyleSheet.absoluteFillObject} onError={() => setFailed(uri)} />
      ) : <Text style={s.initials}>{initials}</Text>}
      <View style={s.fade} />
      <View style={s.shade} />
    </View>
  );
}

// Reusable information modal
const ProfileModal = ({ visible, title, message, onClose, icon, styles, animate }) => (
  <Modal
    visible={visible}
    transparent
    animationType={animate ? 'fade' : 'none'}
    onRequestClose={onClose}
  >
    <View style={styles.modalOverlay}>
      <View style={styles.modalCard}>
        <View style={styles.modalIcon}>
          <Ionicons
            name={icon || 'information-circle-outline'}
            size={27}
            color={styles.gold.color}
          />
        </View>

        <Text style={styles.modalTitle}>{title}</Text>

        <Text style={styles.modalMessage}>{message}</Text>

        <Pressable
          style={pressedStyle(styles.modalButton, styles.dim)} accessibilityRole="button"
          onPress={onClose}
        >
          <Text style={styles.modalButtonText}>Got it</Text>
        </Pressable>
      </View>
    </View>
  </Modal>
);

const CustomerProfileScreen = ({ route } = {}) => {
  const styles = useThemedStyles(makeStyles);
  const animate = useMotionEnabled();
  const navigation = useNavigation();
  const { user, logout, token } = useAuthStore();
  const account = accountOf({ user });
  const summary = useLoyalty(account);
  const rewardsKey = 'rewards/' + account;

  const openFavorites = () => {
    navigation.getParent()?.navigate('Explore', {
      screen: 'Favorites',
      // Keeps Explore's first screen underneath, so Back and the tab work.
      initial: false,
    });
  };
  const [activeModal, setActiveModal] = useState(null);
  const [noticeOrder, setNoticeOrder] = useState(0);

  // A LOYALTY_EARNED notice opens Rewards once, for the account and role it was addressed to.
  // It only says that points were added; the balance and history are read from the server.
  const loyaltyNotice = route?.params?.openRewards ? route.params.loyaltyNotice : null;
  useEffect(() => {
    if (!loyaltyNotice || openedNotices.has(loyaltyNotice)) return;
    openedNotices.add(loyaltyNotice);
    navigation.setParams({ openRewards: undefined, loyaltyNotice: undefined });
    if (!token || loyaltyNotice.account !== account || !user?.roles?.includes('CUSTOMER')) return;
    summary.refreshAfter(loyaltyNotice.order);
    setNoticeOrder(loyaltyNotice.order);
    setActiveModal(rewardsKey);
    useNotificationStore.getState().markOpened(loyaltyNotice);
  }, [loyaltyNotice]);

  const name = user?.name || 'Customer';
  const phone = user?.phone || user?.email || 'Phone number unavailable';

  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0].toUpperCase())
    .join('');

  const modalContent = {
    security: {
      title: 'Account Security',
      message:
        'Your account verification status is displayed on your profile. You can change your password from the Session & Security section below.',
      icon: 'shield-checkmark-outline',
    },
    ai: {
      title: 'AI Hairstyle Studio',
      message:
        'Discover hairstyle recommendations tailored to your preferences. This feature is being prepared.',
      icon: 'sparkles-outline',
    },
    payments: {
      title: 'Payment Methods',
      message:
        'Payment methods are not available yet. You will be able to manage your payment options here when payment integration is ready.',
      icon: 'card-outline',
    },
    terms: {
      title: 'Terms & Policies',
      message:
        'Our privacy policy and booking terms will be available here.',
      icon: 'document-text-outline',
    },
    delete: {
      title: 'Delete Account',
      message:
        'Account deletion is not currently available. Your account and personal data have not been changed.',
      icon: 'trash-outline',
    },
  };

  const openModal = (modal) => {
    setActiveModal(modal);
  };

  const closeModal = () => {
    setActiveModal(null);
  };

  const handleLogout = () => {
    setActiveModal('logout');
  };

  const handleChangePassword = () => {
    navigation.navigate('UpdatePassword');
  };

  const confirmLogout = async () => {
    closeModal();
    await logout();
    toast.success("You've been logged out successfully.");
  };

  const currentModal = modalContent[activeModal];

  return (
    <View style={styles.page}>
      <StatusBar barStyle="light-content" backgroundColor={styles.header.backgroundColor} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll}>
        <SafeAreaView style={styles.header} edges={['top']}>
          <View style={styles.top}>
            <Text style={styles.brand}>trimly</Text>
            <Text accessibilityRole="header" style={styles.title}>Profile</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Notifications"
              style={pressedStyle(styles.bell, styles.dim)} onPress={() => navigation.navigate('Notifications')}>
              <Ionicons name="notifications-outline" size={24} color={styles.name.color} />
            </Pressable>
          </View>
          <View style={styles.identity}>
            <Portrait key={account} uri={user?.profilePhoto} initials={initials} />
            <View style={styles.bio}>
              <View style={styles.nameRow}>
                <Text style={styles.name}>{name}</Text>
                {!!user?.isVerified && <Ionicons name="checkmark-circle" size={18}
                  accessible accessibilityLabel="Verified" color={styles.verified.color} />}
              </View>
              <Text selectable style={styles.phone}>{phone}</Text>
              <Pressable accessibilityRole="button" style={pressedStyle(styles.edit, styles.dim)}
                onPress={() => navigation.navigate('EditCustomerProfile')}>
                <Ionicons name="pencil-outline" size={17} color={styles.name.color} />
                <Text style={styles.editLabel}>Edit profile</Text>
              </Pressable>
            </View>
          </View>
        </SafeAreaView>

        <View style={styles.body}>
          <Pressable accessibilityRole="button" accessibilityHint="Opens your points history"
            style={pressedStyle(styles.ticket, animate ? styles.down : styles.dim)}
            disabled={!account || !token}
            onPress={() => {
              if (!summary.loading) summary.reload();
              openModal(rewardsKey);
            }}>
            <View style={styles.pass}>
              <View style={styles.copy}>
                <Text style={styles.gold}>★  TRIMLY REWARDS</Text>
                <Text style={styles.amount}>{summary.data ? pointsText(summary.data.balance)
                  : summary.loading ? 'Loading points.' : 'Balance unavailable'}</Text>
                <Text style={styles.description}>{summary.data ? bonusText(summary.data.visitsUntilBonus)
                  : 'Earn points when you complete and pay for a visit.'}</Text>
              </View>
              <MaterialCommunityIcons accessible={false} name="content-cut" size={62}
                color={styles.gold.color} style={styles.art} />
            </View>
            <View style={styles.tear}>
              <View style={[styles.notch, { left: -10 }]} />
              <View style={[styles.notch, { right: -10 }]} />
            </View>
            <View style={styles.history}>
              <Text style={styles.label}>{summary.error ? 'Retry and view history' : 'View points history'}</Text>
              <Ionicons name="arrow-forward" size={22} color={styles.label.color} />
            </View>
          </Pressable>

          <View style={styles.group}>
            <MenuRow icon="heart-outline" title="Saved Salons & Barbers" onPress={openFavorites} />
            <MenuRow icon="star-outline" title="My reviews" onPress={() => openModal('reviews')} />
            <MenuRow icon="notifications-outline" title="Notifications & Reminders" onPress={() => navigation.navigate('Notifications')} />
            <MenuRow icon="shield-checkmark-outline" title="Account Security"
              status={user?.isVerified ? undefined : 'Pending'} onPress={() => openModal('security')} />
          </View>
          <View style={styles.group}>
            <MenuRow icon="sparkles-outline" title="AI Hairstyle Studio" status="Coming soon" onPress={() => openModal('ai')} />
            <MenuRow icon="card-outline" title="Payment Methods" onPress={() => openModal('payments')} />
            <MenuRow icon="document-text-outline" title="Terms & Policies" onPress={() => openModal('terms')} />
          </View>
          <Text accessibilityRole="header" style={styles.section}>Session & Security</Text>
          <View style={styles.group}>
            <MenuRow icon="lock-closed-outline" title="Change Password" onPress={handleChangePassword} />
            <MenuRow icon="log-out-outline" title="Sign Out of Account" onPress={handleLogout} />
            <MenuRow icon="trash-outline" title="Delete Account & Personal Data" danger onPress={() => openModal('delete')} />
          </View>
        </View>
      </ScrollView>

      {activeModal === rewardsKey && !!account && !!token && (
        <Rewards key={account} account={account} summary={summary} close={closeModal} noticeOrder={noticeOrder} />
      )}

      {activeModal === 'reviews' && !!account && !!token && (
        <ReviewList key={account} kind="mine" account={account} title="My reviews" close={closeModal} />
      )}

      {/* Information Modal */}
      <ProfileModal styles={styles} animate={animate}
        visible={!!currentModal}
        title={currentModal?.title}
        message={currentModal?.message}
        icon={currentModal?.icon}
        onClose={closeModal}
      />

      {/* Logout Confirmation */}
      <Modal
        visible={activeModal === 'logout'}
        transparent
        animationType={animate ? 'fade' : 'none'}
        onRequestClose={closeModal}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalIcon}>
              <Ionicons
                name="log-out-outline"
                size={27}
                color={styles.gold.color}
              />
            </View>

            <Text style={styles.modalTitle}>
              Sign Out
            </Text>

            <Text style={styles.modalMessage}>
              Are you sure you want to sign out of your Trimly account?
            </Text>

            <Pressable
              style={pressedStyle(styles.modalButton, styles.dim)} accessibilityRole="button"
              onPress={confirmLogout}
            >
              <Text style={styles.modalButtonText}>
                Sign Out
              </Text>
            </Pressable>

            <Pressable
              style={pressedStyle(styles.cancelButton, styles.dim)} accessibilityRole="button"
              onPress={closeModal}
            >
              <Text style={styles.cancelButtonText}>
                Cancel
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
};

function makeStyles({ colors: c, typography: t, spacing: p, radius: r, minTouchSize, luxury: l }) {
  const line = { flexDirection: 'row', alignItems: 'center', gap: p.sm };
  const target = { minHeight: minTouchSize, alignItems: 'center', justifyContent: 'center' };
  return {
    page: { flex: 1, backgroundColor: l.canvas },
    scroll: { paddingBottom: p.xl },
    header: { ...l.glass, borderTopWidth: 0, borderBottomLeftRadius: 30, borderBottomRightRadius: 30, overflow: 'hidden' },
    top: { ...line, paddingStart: p.lg, paddingEnd: p.sm, gap: p.md },
    brand: { ...t.heading, fontWeight: '800', color: c.onChrome },
    title: { ...t.subheading, fontWeight: '500', color: c.onChrome, borderLeftWidth: 1,
      borderLeftColor: c.onChromeMuted, paddingLeft: p.md, flex: 1 },
    bell: { ...target, width: minTouchSize },
    identity: { flexDirection: 'row', alignItems: 'flex-end' },
    portrait: { width: '40%', aspectRatio: 1, alignItems: 'center', justifyContent: 'center' },
    fade: { ...StyleSheet.absoluteFillObject, backgroundImage: l.fade },
    shade: { ...StyleSheet.absoluteFillObject, backgroundImage: l.portrait },
    initials: { ...t.title, color: c.onChrome },
    bio: { flex: 1, alignSelf: 'center', padding: p.md, paddingStart: p.xs, gap: p.xs },
    nameRow: { ...line, gap: p.xs },
    name: { ...t.heading, flexShrink: 1, color: c.onChrome },
    phone: { ...t.body, color: c.onChromeMuted },
    verified: { color: c.success },
    edit: { ...line, minHeight: minTouchSize, alignSelf: 'flex-start' },
    editLabel: { ...t.label, color: c.onChrome, flexShrink: 1 },
    body: { padding: p.lg, paddingTop: p.xl, gap: p.lg },
    ticket: { ...l.raised, borderWidth: 1, borderColor: l.gold, backgroundColor: c.card, borderRadius: r.card },
    pass: { ...line, padding: p.lg },
    copy: { flex: 1, gap: p.xs },
    art: { opacity: 0.7, transform: [{ rotate: '-35deg' }] },
    gold: { ...t.caption, fontWeight: '800', letterSpacing: 1, color: c.goldOnCard },
    amount: { ...t.title, color: c.onCard },
    description: { ...t.body, color: c.onCardMuted },
    tear: { borderTopWidth: 1, borderColor: l.gold, borderStyle: 'dashed' },
    notch: { position: 'absolute', top: -10, width: 19, height: 19, borderRadius: 10, backgroundColor: l.canvas },
    history: { ...line, paddingHorizontal: p.lg, minHeight: 54, paddingVertical: p.sm },
    group: { ...l.panel, backgroundColor: l.paper, borderRadius: r.card, overflow: 'hidden' },
    row: { ...line, gap: p.md, paddingHorizontal: p.lg, paddingVertical: p.md, minHeight: 56,
      borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.cardDivider },
    label: { ...t.label, flex: 1, color: c.onCard },
    status: { ...t.caption, color: c.onCardMuted, maxWidth: '35%' },
    danger: { color: c.onError },
    section: { ...t.subheading, color: c.onCard },
    pressed: l.pressed,
    dim: { opacity: 0.68 },
    down: { opacity: 0.88, transform: [{ scale: 0.98 }] },
    modalOverlay: { flex: 1, padding: p.lg, justifyContent: 'center', backgroundColor: c.photoShade },
    modalCard: { backgroundColor: c.card, padding: p.xl, gap: p.md, borderRadius: r.card },
    modalIcon: { alignSelf: 'center' },
    modalTitle: { ...t.heading, color: c.onCard, textAlign: 'center' },
    modalMessage: { ...t.body, color: c.onCardMuted, textAlign: 'center' },
    modalButton: { ...target, backgroundColor: c.action, borderRadius: r.pill },
    modalButtonText: { ...t.label, color: c.onAction },
    cancelButton: target,
    cancelButtonText: { ...t.label, color: c.onCard },
  };
}

export default CustomerProfileScreen;
