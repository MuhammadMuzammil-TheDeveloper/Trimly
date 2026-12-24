import {
  View,
  Text,
  Image,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  Alert,
  ActivityIndicator,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import React, { useEffect } from 'react';
import useBarberStore from '../../store/useBarberStore';
import Colors from '../../constants/Colors';
import useAuthStore from '../../store/useAuthStore';
import BarberHeader from '../../components/Barber/BarberHeader';
import { switchMode } from '../../services/roleMode';
import { accountOf } from '../../utils/bookingUtils';
import { getLanguage } from '../../utils/barberText';
import { chooseLanguage } from '../../services/language';

// ---------------------------------------------------------------------------
// Small building blocks
// ---------------------------------------------------------------------------

const SectionHeading = ({ title }) => (
  <View style={styles.sectionHeadingRow}>
    <View style={styles.sectionBar} />
    <Text style={styles.sectionHeading}>{title}</Text>
  </View>
);

const InfoCard = ({ icon, title, subtitle, action, children }) => (
  <View style={styles.card}>
    <View style={styles.cardHeader}>
      <View style={styles.iconTile}>
        <MaterialCommunityIcons name={icon} size={20} color={Colors.accent} />
      </View>

      <View style={styles.cardHeaderText}>
        <Text style={styles.cardTitle}>{title}</Text>
        <Text style={styles.cardSubtitle}>{subtitle}</Text>
      </View>

      {action}
    </View>

    {children}
  </View>
);

const MenuItem = ({ icon, title, description, onPress }) => (
  <TouchableOpacity
    style={styles.menuItem}
    onPress={onPress}
    activeOpacity={0.7}
  >
    <View style={styles.iconTile}>
      <Ionicons name={icon} size={20} color={Colors.accent} />
    </View>

    <View style={styles.menuText}>
      <Text style={styles.menuTitle}>{title}</Text>
      <Text style={styles.menuDescription}>{description}</Text>
    </View>

    <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
  </TouchableOpacity>
);

const ContactRow = ({ children, label, value }) => (
  <View style={styles.contactRow}>
    <View style={styles.iconTile}>{children}</View>

    <View style={styles.contactDetails}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text style={styles.fieldValue}>{value}</Text>
    </View>
  </View>
);

const StatCard = ({ value, label, icon }) => (
  <View style={styles.statCard}>
    <View style={styles.statValueRow}>
      {icon ? (
        <Ionicons name={icon} size={15} color={Colors.secondary} />
      ) : null}
      <Text style={styles.statNumber}>{value}</Text>
    </View>
    <Text style={styles.statLabel}>{label}</Text>
  </View>
);

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

export default function BarberProfileScreen({ navigation }) {
  const { user, logout } = useAuthStore();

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

  const bio = barberProfile?.bio || '';

  const specialties = Array.isArray(barberProfile?.specialties)
    ? barberProfile.specialties
    : [];

  const rating = barberProfile?.avgRating;
  const reviewCount = barberProfile?.ratingCount;
  const experience = null;

  const ratingText = rating != null ? Number(rating).toFixed(1) : '—';

  const showComingSoon = (feature) => {
    Alert.alert(feature, 'This feature will be available soon.');
  };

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
        onPress: logout,
      },
    ]);
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar barStyle="light-content" backgroundColor={Colors.primary} />

      <BarberHeader navigation={navigation} />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Profile Hero */}
        <View style={styles.hero}>
          <View style={styles.orbitalRingOuter} />
          <View style={styles.orbitalRingInner} />

          <View style={styles.heroTopRow}>
            <View style={styles.accountBadge}>
              <View style={styles.accountDot} />
              <Text style={styles.accountBadgeText}>BARBER ACCOUNT</Text>
            </View>

            <View style={styles.salonChip}>
              <MaterialCommunityIcons
                name="store-outline"
                size={13}
                color={Colors.accent}
              />
              <Text style={styles.salonName} numberOfLines={1}>
                {salonName}
              </Text>
            </View>
          </View>

          <View style={styles.heroCenter}>
            <View style={styles.avatarRing}>
              {profilePhoto ? (
                <Image source={{ uri: profilePhoto }} style={styles.avatar} />
              ) : (
                <View style={styles.avatarFallback}>
                  <Ionicons name="person" size={44} color={Colors.accent} />
                </View>
              )}
            </View>

            <Text style={styles.heroName}>{name}</Text>
            <Text style={styles.heroRole}>Professional Barber</Text>

            <View style={styles.ratingPill}>
              <Ionicons name="star" size={14} color={Colors.accent} />
              <Text style={styles.ratingText}>{ratingText}</Text>
              <Text style={styles.reviewText}>
                {reviewCount != null
                  ? `(${reviewCount} reviews)`
                  : '(No reviews yet)'}
              </Text>
            </View>

            <TouchableOpacity
              style={styles.editButton}
              onPress={() => navigation.navigate('EditCustomerProfile')}
              activeOpacity={0.85}
            >
              <Ionicons name="pencil" size={15} color={Colors.primary} />
              <Text style={styles.editButtonText}>Edit Profile</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Stats overlapping the hero */}
        <View style={styles.statsRow}>
          <StatCard
            value={experience != null ? `${experience}+` : '—'}
            label="YEARS EXP."
          />
          <StatCard value={reviewCount ?? '—'} label="REVIEWS" />
          <StatCard value={ratingText} label="RATING" icon="star" />
        </View>

        <View style={styles.body}>
          {barberProfileLoading && (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={Colors.secondary} />
              <Text style={styles.emptyText}>Loading barber profile...</Text>
            </View>
          )}

          {barberProfileError && (
            <TouchableOpacity
              style={styles.errorBox}
              onPress={fetchMyProfile}
            >
              <Ionicons
                name="alert-circle-outline"
                size={18}
                color={Colors.error}
              />
              <Text style={styles.errorText}>
                {barberProfileError} Tap to retry.
              </Text>
            </TouchableOpacity>
          )}

          {/* Professional Bio */}
          <SectionHeading title="PROFESSIONAL PROFILE" />

          <InfoCard
            icon="content-cut"
            title="About & Specialties"
            subtitle="Your professional experience and craft"
            action={(
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Edit bio and specialties"
                disabled={!barberProfile}
                onPress={() => navigation.navigate('BarberEditAbout')}
                hitSlop={8}
                activeOpacity={0.8}
                style={[styles.aboutEdit, !barberProfile && styles.aboutEditOff]}
              >
                <Ionicons name="pencil" size={13} color={Colors.textGold} />
                <Text style={styles.aboutEditText}>Edit</Text>
              </TouchableOpacity>
            )}
          >

            <Text style={styles.bioText}>
              {bio ||
                'Add a short introduction about your barbering experience and services.'}
            </Text>

            <View style={styles.divider} />

            <Text style={styles.subheading}>SPECIALTIES</Text>

            {specialties.length > 0 ? (
              <View style={styles.specialtiesContainer}>
                {specialties.map((item, index) => (
                  <View
                    key={`${item}-${index}`}
                    style={styles.specialtyChip}
                  >
                    <View style={styles.chipDot} />
                    <Text style={styles.chipText}>{item}</Text>
                  </View>
                ))}
              </View>
            ) : (
              <Text style={styles.emptyText}>No specialties added yet.</Text>
            )}
          </InfoCard>

          {/* Account Information */}
          <SectionHeading title="ACCOUNT CREDENTIALS" />

          <InfoCard
            icon="account-circle-outline"
            title="Account Information"
            subtitle="Your contact and login details"
          >
            <ContactRow label="EMAIL ADDRESS" value={email}>
              <Ionicons name="mail" size={17} color={Colors.accent} />
            </ContactRow>

            <View style={styles.divider} />

            <ContactRow label="PHONE NUMBER" value={phone}>
              <Ionicons name="call" size={17} color={Colors.accent} />
            </ContactRow>

            <View style={styles.divider} />

            <ContactRow label="SALON AFFILIATION" value={salonName}>
              <MaterialCommunityIcons
                name="store-outline"
                size={18}
                color={Colors.accent}
              />
            </ContactRow>
          </InfoCard>

          {/* Language of the barber's daily screens */}
          <View style={[styles.card, styles.languageRow]}>
            <Text style={[styles.cardTitle, { flex: 1 }]}>Language / زبان</Text>
            {[['en', 'English'], ['ur', 'اردو']].map(([code, name]) => (
              <TouchableOpacity
                key={code}
                accessibilityRole="radio"
                accessibilityState={{ checked: getLanguage() === code }}
                onPress={() => chooseLanguage(code)}
                style={[styles.languageChoice, getLanguage() === code && styles.languageChosen]}
              >
                <Text style={[styles.languageText, getLanguage() === code && styles.languageChosenText]}>{name}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Barber Management */}
          <SectionHeading title="CLIENT & PERFORMANCE" />

          <View style={styles.card}>
            {user?.roles?.includes('SALON_OWNER') && (
              <>
                <MenuItem
                  icon="swap-horizontal-outline"
                  title="Switch to Owner"
                  description="Manage your salon, staff and services"
                  onPress={() => switchMode(accountOf({ user }), 'Owner')}
                />

                <View style={styles.divider} />
              </>
            )}

            <MenuItem
              icon="star-outline"
              title="Customer Reviews"
              description="View ratings and customer feedback"
              onPress={() => navigation.getParent()?.navigate('Reviews')}
            />

            <View style={styles.divider} />

            <MenuItem
              icon="trending-up-outline"
              title="Personal Statistics"
              description="Appointments, performance and earnings"
              onPress={() => navigation.getParent()?.navigate('BarberStatistics')}
            />

            <View style={styles.divider} />

            <MenuItem
              icon="chatbubble-ellipses-outline"
              title="Customer Messages"
              description="Manage appointment inquiries"
              onPress={() => navigation.navigate('Inbox')}
            />

            <View style={styles.divider} />

            <MenuItem
              icon="shield-checkmark-outline"
              title="Change Password"
              description="Update your account password"
              onPress={handleChangePassword}
            />
          </View>

          {/* Logout */}
          <TouchableOpacity
            style={styles.logoutCard}
            onPress={handleLogout}
            activeOpacity={0.75}
          >
            <View style={styles.logoutIcon}>
              <Ionicons name="log-out-outline" size={20} color={Colors.error} />
            </View>

            <View style={styles.logoutText}>
              <Text style={styles.logoutTitle}>Log Out</Text>
              <Text style={styles.logoutSubtitle}>
                Sign out from your barber account
              </Text>
            </View>

            <Ionicons name="chevron-forward" size={17} color={Colors.error} />
          </TouchableOpacity>

        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.primary,
  },

  scrollView: {
    flex: 1,
    backgroundColor: Colors.background,
  },

  scrollContent: {
    paddingBottom: 30,
  },

  body: {
    paddingHorizontal: 16,
  },

  // Hero
  hero: {
    backgroundColor: Colors.primary,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: Colors.borderDark,
    marginHorizontal: 16,
    marginTop: 16,
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 56,
    overflow: 'hidden',
  },

  orbitalRingOuter: {
    position: 'absolute',
    width: 320,
    height: 320,
    borderRadius: 160,
    borderWidth: 1,
    borderColor: 'rgba(229, 184, 117, 0.08)',
    top: -120,
    right: -100,
  },

  orbitalRingInner: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
    borderWidth: 1,
    borderColor: 'rgba(229, 184, 117, 0.12)',
    top: -70,
    right: -50,
  },

  heroTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },

  accountBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(77, 155, 115, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(77, 155, 115, 0.3)',
    borderRadius: 10,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },

  accountDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.success,
    marginRight: 6,
  },

  accountBadgeText: {
    color: Colors.success,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },

  salonChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Colors.surfaceDark,
    borderWidth: 1,
    borderColor: Colors.borderDark,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginLeft: 10,
    flexShrink: 1,
  },

  salonName: {
    color: Colors.textLight,
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
  },

  heroCenter: {
    alignItems: 'center',
  },

  avatarRing: {
    width: 116,
    height: 116,
    borderRadius: 58,
    borderWidth: 2,
    borderColor: Colors.accent,
    padding: 4,
    marginBottom: 14,
  },

  avatar: {
    width: '100%',
    height: '100%',
    borderRadius: 54,
  },

  avatarFallback: {
    width: '100%',
    height: '100%',
    borderRadius: 54,
    backgroundColor: Colors.surfaceDarkSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },

  heroName: {
    color: Colors.white,
    fontSize: 26,
    fontWeight: '700',
    fontFamily: 'serif',
    textAlign: 'center',
  },

  heroRole: {
    color: Colors.accent,
    fontSize: 14,
    fontWeight: '600',
    marginTop: 4,
    marginBottom: 12,
  },

  ratingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surfaceDark,
    borderWidth: 1,
    borderColor: Colors.borderDark,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 18,
    marginBottom: 16,
    gap: 6,
  },

  ratingText: {
    color: Colors.accent,
    fontSize: 14,
    fontWeight: '800',
  },

  reviewText: {
    color: Colors.textMuted,
    fontSize: 12,
  },

  editButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.accent,
    paddingVertical: 12,
    paddingHorizontal: 28,
    borderRadius: 14,
    gap: 7,
  },

  editButtonText: {
    color: Colors.primary,
    fontSize: 14,
    fontWeight: '800',
  },

  // Stats
  statsRow: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    marginTop: -34,
    marginBottom: 6,
  },

  statCard: {
    flex: 1,
    backgroundColor: Colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingVertical: 14,
    alignItems: 'center',
    elevation: 3,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },

  statValueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 4,
  },

  statNumber: {
    color: Colors.text,
    fontSize: 20,
    fontWeight: '800',
  },

  statLabel: {
    color: Colors.textSecondary,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
  },

  // Sections
  sectionHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 20,
    marginBottom: 10,
    marginLeft: 2,
  },

  sectionBar: {
    width: 4,
    height: 16,
    borderRadius: 2,
    backgroundColor: Colors.secondary,
    marginRight: 8,
  },

  sectionHeading: {
    color: Colors.text,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.8,
  },

  card: {
    backgroundColor: Colors.surface,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.border,
  },

  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },

  iconTile: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },

  cardHeaderText: {
    marginLeft: 12,
    flex: 1,
  },

  cardTitle: {
    color: Colors.text,
    fontSize: 16,
    fontWeight: '700',
  },

  cardSubtitle: {
    color: Colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },

  languageRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 16 },
  languageChoice: { minHeight: 40, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 20, borderWidth: 1, borderColor: Colors.border },
  languageChosen: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  languageText: { color: Colors.text, fontSize: 14, fontWeight: '700' },
  languageChosenText: { color: Colors.accent },

  aboutEdit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 34,
    paddingHorizontal: 14,
    marginLeft: 8,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: Colors.secondary,
  },
  aboutEditOff: { opacity: 0.4 },
  aboutEditText: { color: Colors.textGold, fontSize: 13, fontWeight: '700' },

  bioText: {
    color: Colors.textSecondary,
    fontSize: 14,
    lineHeight: 22,
  },

  divider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: 13,
  },

  subheading: {
    color: Colors.textSecondary,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.8,
    marginBottom: 10,
  },

  specialtiesContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },

  specialtyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },

  chipDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: Colors.accent,
    marginRight: 7,
  },

  chipText: {
    color: Colors.textLight,
    fontSize: 12,
    fontWeight: '700',
  },

  emptyText: {
    color: Colors.textMuted,
    fontSize: 13,
  },

  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 16,
  },

  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FBEDED',
    borderRadius: 12,
    padding: 12,
    marginTop: 16,
  },

  errorText: {
    color: Colors.error,
    fontSize: 13,
    flex: 1,
  },

  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  contactDetails: {
    flex: 1,
    marginLeft: 12,
  },

  fieldLabel: {
    color: Colors.textMuted,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
    marginBottom: 3,
  },

  fieldValue: {
    color: Colors.text,
    fontSize: 14,
    fontWeight: '700',
  },

  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },

  menuText: {
    flex: 1,
    marginLeft: 12,
  },

  menuTitle: {
    color: Colors.text,
    fontSize: 14,
    fontWeight: '700',
  },

  menuDescription: {
    color: Colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },

  logoutCard: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: '#F2D8D8',
    borderRadius: 16,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 20,
    marginBottom: 20,
  },

  logoutIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#FCEAEA',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },

  logoutText: {
    flex: 1,
  },

  logoutTitle: {
    color: Colors.error,
    fontSize: 15,
    fontWeight: '700',
  },

  logoutSubtitle: {
    color: Colors.textMuted,
    fontSize: 12,
    marginTop: 2,
  },

  footer: {
    alignItems: 'center',
    marginBottom: 12,
  },

  footerTitle: {
    color: Colors.secondary,
    fontSize: 14,
    fontFamily: 'serif',
    fontStyle: 'italic',
    marginBottom: 3,
  },

  footerSubtitle: {
    color: Colors.textMuted,
    fontSize: 11,
  },
});
