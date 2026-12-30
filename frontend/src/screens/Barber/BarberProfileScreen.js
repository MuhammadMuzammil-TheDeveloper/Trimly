import {
  View,
  Text,
  Image,
  ScrollView,
  Pressable,
  StatusBar,
  Alert,
  ActivityIndicator,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect } from 'react';
import useBarberStore from '../../store/useBarberStore';
import useAuthStore from '../../store/useAuthStore';
import BarberHeader from '../../components/Barber/BarberHeader';
import { InfoRow, MenuRow, RowGroup } from '../../components/Barber/ProfileSection';
import Colors from '../../constants/Colors';
import { useThemedStyles } from '../../theme/useTheme';
import { initialsOf } from '../../utils/salonMap';
import { switchMode } from '../../services/roleMode';
import { accountOf } from '../../utils/bookingUtils';
import { toast } from '../../utils/toast';

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

export default function BarberProfileScreen({ navigation }) {
  const { user, logout } = useAuthStore();
  const styles = useThemedStyles(makeStyles);

  const {
    barberProfile,
    barberProfileLoading,
    barberProfileError,
    fetchMyProfile,
  } = useBarberStore();

  // Fetch barber profile from backend
  useEffect(() => {
    fetchMyProfile();
  }, [fetchMyProfile]);

  // User account information
  const name = user?.name || 'Barber';
  const email = user?.email || 'Not available';
  const phone = user?.phone || 'Not available';
  const profilePhoto = user?.profilePhoto;

  // Barber profile information from API
  const salonName =
    barberProfile?.currentBranchId?.name || 'No salon assigned';
  // Where that salon is: its area, or the street address when no area was saved.
  const salonArea =
    barberProfile?.currentBranchId?.area || barberProfile?.currentBranchId?.address || '';

  const bio = barberProfile?.bio || '';

  const specialties = Array.isArray(barberProfile?.specialties)
    ? barberProfile.specialties
    : [];

  const rating = barberProfile?.avgRating;
  const reviewCount = barberProfile?.ratingCount;
  // Shown only once the profile is read, so nothing is claimed before it is known.
  const available = barberProfile ? barberProfile.isAvailable !== false : null;
  const reviewNote = reviewCount ? `★ ${Number(rating || 0).toFixed(1)} (${reviewCount})` : '';
  const isOwner = user?.roles?.includes('SALON_OWNER');

  // Navigate to the Update Password screen in the profile stack
  const handleChangePassword = () => {
    navigation.navigate('UpdatePassword');
  };

  const handleLogout = () => {
    Alert.alert('Log Out', 'Are you sure you want to log out?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log Out',
        style: 'destructive',
        onPress: async () => {
          await logout();
          toast.success("You've been logged out successfully.");
        },
      },
    ]);
  };

  const dim = ({ pressed }) => pressed && styles.pressed;

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar barStyle="light-content" backgroundColor={styles.safeArea.backgroundColor} />

      <BarberHeader navigation={navigation} />

      <ScrollView style={styles.page} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          <View style={styles.identity}>
            {profilePhoto ? (
              <Image source={{ uri: profilePhoto }} style={styles.portrait} />
            ) : (
              <View style={[styles.portrait, styles.portraitEmpty]}>
                <Text style={styles.initials}>{initialsOf(name)}</Text>
              </View>
            )}
            <View style={styles.who}>
              <Text style={styles.name} numberOfLines={2} accessibilityRole="header">{name}</Text>
              <Text style={styles.role}>Barber</Text>
              {available != null && (
                <View style={styles.status}>
                  <View style={[styles.dot, available ? styles.dotOn : styles.dotOff]} />
                  <Text style={styles.statusText}>{available ? 'Taking bookings' : 'Not taking bookings'}</Text>
                </View>
              )}
            </View>
          </View>
          <Pressable style={state => [styles.editButton, dim(state)]} accessibilityRole="button"
            onPress={() => navigation.navigate('EditCustomerProfile')}>
            <Ionicons name="pencil-outline" size={15} color={styles.editLabel.color} />
            <Text style={styles.editLabel}>Edit profile</Text>
          </Pressable>
        </View>

        <View style={styles.body}>
          {barberProfileLoading && (
            <View style={styles.notice}>
              <ActivityIndicator size="small" color={styles.link.color} />
              <Text style={styles.muted}>Loading barber profile...</Text>
            </View>
          )}
          {barberProfileError && (
            <Pressable style={state => [styles.notice, dim(state)]} onPress={fetchMyProfile} accessibilityRole="button">
              <Ionicons name="alert-circle-outline" size={18} color={styles.error.color} />
              <Text style={styles.error}>{barberProfileError} Tap to retry.</Text>
            </Pressable>
          )}

          <View>
            <View style={styles.aboutHead}>
              <Text style={styles.heading} accessibilityRole="header">About me</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Edit bio and specialties"
                disabled={!barberProfile} onPress={() => navigation.navigate('BarberEditAbout')} hitSlop={12}
                style={state => [!barberProfile && styles.off, dim(state)]}>
                <Text style={styles.link}>Edit</Text>
              </Pressable>
            </View>
            <View style={styles.aboutBox}>
              <Text style={bio ? styles.bio : styles.muted}>
                {bio || 'Tell customers a little about your work.'}
              </Text>
              {specialties.length > 0 ? (
                <View style={styles.chips}>
                  {specialties.map((item, index) => (
                    <Text key={`${item}-${index}`} style={styles.chip}>{item}</Text>
                  ))}
                </View>
              ) : (
                <Text style={styles.muted}>No specialties added yet.</Text>
              )}
            </View>
          </View>

          <RowGroup title="Contact">
            <InfoRow icon="storefront-outline" label="Salon" value={salonName} detail={salonArea} />
            <InfoRow icon="call-outline" label="Phone" value={phone} />
            <InfoRow icon="mail-outline" label="Email" value={email} />
          </RowGroup>

          <RowGroup title="Work">
            <MenuRow icon="star-outline" title="My reviews" note={reviewNote}
              onPress={() => navigation.getParent()?.navigate('Reviews')} />
            <MenuRow icon="stats-chart-outline" title="My statistics"
              onPress={() => navigation.getParent()?.navigate('BarberStatistics')} />
            <MenuRow icon="chatbubble-outline" title="Messages" onPress={() => navigation.navigate('Inbox')} />
          </RowGroup>

          <RowGroup title="Account">
            {isOwner && (
              <MenuRow icon="swap-horizontal-outline" title="Switch to Owner"
                onPress={() => switchMode(accountOf({ user }), 'Owner')} />
            )}
            <MenuRow icon="lock-closed-outline" title="Change password" onPress={handleChangePassword} />
            <MenuRow icon="log-out-outline" title="Log out" danger onPress={handleLogout} />
          </RowGroup>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

function makeStyles({ colors: c, typography: t, spacing: p, radius: r, minTouchSize, luxury: l }) {
  return {
    safeArea: { flex: 1, backgroundColor: l.glass.backgroundColor },
    page: { flex: 1, backgroundColor: l.canvas },
    scroll: { paddingBottom: p.xxl },

    // A clean charcoal, a step lighter than the black header above it.
    hero: { backgroundColor: Colors.hero, borderBottomLeftRadius: 30, borderBottomRightRadius: 30,
      paddingHorizontal: p.xl, paddingTop: p.lg, paddingBottom: p.xl, gap: p.lg },
    identity: { flexDirection: 'row', alignItems: 'center', gap: p.lg },
    portrait: { width: 92, height: 92, borderRadius: 46 },
    portraitEmpty: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: l.gold },
    initials: { ...t.title, color: c.onChrome },
    who: { flex: 1, gap: p.xs },
    name: { ...t.heading, fontSize: 21, lineHeight: 27, color: c.onChrome },
    role: { ...t.caption, fontSize: 13, color: c.onChromeMuted },
    status: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: p.xs },
    dot: { width: 8, height: 8, borderRadius: 4 },
    dotOn: { backgroundColor: c.success },
    dotOff: { backgroundColor: c.warning },
    statusText: { ...t.caption, fontSize: 12, color: c.onChrome },
    editButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: p.sm, minHeight: 44,
      borderRadius: r.pill, borderWidth: 1, borderColor: l.gold },
    editLabel: { ...t.label, fontSize: 14, fontWeight: '800', color: c.onChrome },

    body: { padding: p.lg, paddingTop: p.xl, gap: p.lg },
    notice: { flexDirection: 'row', alignItems: 'center', gap: p.sm, minHeight: minTouchSize },
    error: { ...t.caption, flex: 1, color: c.onError },
    aboutHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: p.xs },
    heading: { ...t.label, fontSize: 15, fontWeight: '800', color: c.onCard },
    link: { ...t.label, fontSize: 14, fontWeight: '800', color: c.goldOnCard },
    off: { opacity: 0.4 },
    aboutBox: { ...l.panel, backgroundColor: l.paper, borderRadius: r.card, borderWidth: 1, borderColor: c.cardDivider,
      padding: p.lg, gap: p.sm },
    bio: { ...t.body, fontSize: 14, lineHeight: 21, fontWeight: '500', color: Colors.hero },
    muted: { ...t.caption, fontSize: 13, color: '#5C554C' },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: p.sm, marginTop: p.md },
    chip: { ...t.caption, fontSize: 12, fontWeight: '700', color: Colors.goldDeep, paddingHorizontal: p.md,
      paddingVertical: 5, borderRadius: r.pill, borderWidth: 1, borderColor: Colors.goldLine,
      backgroundColor: Colors.goldTint, overflow: 'hidden' },
    pressed: { opacity: 0.68 },
  };
}
