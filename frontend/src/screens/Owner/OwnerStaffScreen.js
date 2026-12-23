
import React, { useCallback } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useFocusEffect } from '@react-navigation/native';

import Colors from '../../constants/Colors';
import useOwnerStaff, { useStaffScope } from './Staff/useOwnerStaff';
import useOwnerSalonStore from '../../store/useOwnerSalonStore';
import { idOf } from '../../utils/bookingUtils';

const OwnerStaffScreen = () => {
  const scope = useStaffScope();
  const { salons, load, loaded, loading, error, select } = useOwnerSalonStore();
  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (!salons.length) {
    return (
      <View style={styles.centerState}>
        {loading || (!loaded && !error) ? <ActivityIndicator color={Colors.secondary} /> : <>
          <Text style={styles.stateText}>{error || 'No approved salons yet.'}</Text>
          <Pressable style={styles.retryButton} onPress={() => load()}>
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </>}
      </View>
    );
  }
  const picker = (
    <View style={styles.picker}>
      <Text style={styles.sectionTitle}>{scope ? 'Salon' : 'Choose a salon'}</Text>
      {salons.map(salon => {
        const checked = idOf(salon) === scope?.branchId;
        return (
          <Pressable key={idOf(salon)} accessibilityRole="radio" accessibilityState={{ checked }}
            style={[styles.salon, checked && styles.selectedSalon]} onPress={() => select(idOf(salon))}>
            <Ionicons name={checked ? 'radio-button-on' : 'radio-button-off'} size={20} color={Colors.text} />
            <View style={styles.barberInfo}>
              <Text style={styles.barberName}>{salon.name}</Text>
              <Text style={styles.barberPhone}>{[salon.address, salon.area, salon.city].filter(Boolean).join(', ')}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
  if (!scope) return <ScrollView contentContainerStyle={styles.listContent}>{picker}</ScrollView>;
  return <Team key={scope.ownerId + scope.branchId} scope={scope} picker={picker} />;
};

const Team = ({ scope, picker }) => {
  const navigation = useNavigation();
  const { barbers, loading, error, page, total, totalPages, refreshBarbers,
    goToPage, search, setSearch } = useOwnerStaff(scope);

  const renderBarber = ({ item }) => (
    <Pressable
      style={styles.barberCard}
      onPress={() =>
        navigation.navigate('OwnerBarberDetails', {
          barberProfileId: item._id,
          scope,
        })
      }
    >
      <View style={styles.cardTop}>
        <View style={styles.avatar}>
          <Text style={styles.avatarInitial}>
            {item.name?.charAt(0)?.toUpperCase() || 'B'}
          </Text>
        </View>

        <View style={styles.barberInfo}>
          <Text style={styles.barberName}>{item.name || 'Unknown Barber'}</Text>
          <Text style={styles.barberPhone}>
            {item.phone || item.email || 'No contact information'}
          </Text>

          <View style={styles.statusRow}>
            <View
              style={[
                styles.statusDot,
                {
                  backgroundColor: item.isAvailable
                    ? Colors.success
                    : Colors.textMuted,
                },
              ]}
            />
            <Text style={styles.statusText}>
              {item.isAvailable ? 'Available' : 'Unavailable'}
            </Text>
          </View>
        </View>

        <Ionicons name="chevron-forward" size={20} color={Colors.textMuted} />
      </View>

      <View style={styles.cardDivider} />

      <View style={styles.statsRow}>
        <View style={styles.stat}>
          <Text style={styles.statValue}>
            {item.stats?.completedBookings ?? 0}
          </Text>
          <Text style={styles.statLabel}>Completed bookings</Text>
        </View>

        <View style={styles.statDivider} />

        <View style={styles.stat}>
          <View style={styles.ratingRow}>
            <Ionicons name="star" size={13} color={Colors.secondary} />
            <Text style={styles.statValue}>
              {Number(item.avgRating || 0).toFixed(1)}
            </Text>
          </View>
          <Text style={styles.statLabel}>{item.ratingCount || 0} reviews</Text>
        </View>
      </View>
    </Pressable>
  );

  const renderHeader = () => (
    <View>
      <View style={styles.header}>
        <View style={styles.barberInfo}>
          <Text style={styles.heading}>Your Team</Text>
          <Text style={styles.subheading}>Manage your salon's barbers</Text>
        </View>

        <Pressable
          style={styles.addButton}
          onPress={() => navigation.navigate('OwnerAddBarber', { scope })}
        >
          <Ionicons name="add" size={20} color={Colors.white} />
          <Text style={styles.addButtonText}>Add Barber</Text>
        </Pressable>
      </View>

      {picker}
      <Pressable style={styles.action} onPress={() => navigation.navigate('OwnerBarberBookings', { scope })}>
        <Ionicons name="swap-horizontal" size={20} color={Colors.primary} />
        <Text style={[styles.sectionTitle, styles.barberInfo]}>Bookings needing a substitute</Text>
      </Pressable>
      <View style={styles.summaryCard}>
        <View style={styles.summaryIcon}>
          <Ionicons name="people-outline" size={22} color={Colors.secondary} />
        </View>
        <View>
          <Text style={styles.summaryValue}>{total ?? '—'}</Text>
          <Text style={styles.summaryLabel}>{search.trim() ? 'Matching barbers' : 'Total team members'}</Text>
        </View>
      </View>

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>{search.trim() ? 'Search results' : 'All Barbers'}</Text>
        <Text style={styles.sectionCount}>{total == null ? null : total + (total === 1 ? " member" : " members")}</Text>
      </View>

      <View style={styles.searchContainer}>
        <Ionicons name="search-outline" size={19} color={Colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search by name, phone or email"
          placeholderTextColor={Colors.textMuted}
          maxLength={100}
          value={search}
          onChangeText={setSearch}
        />
        {search.length > 0 && (
          <Pressable onPress={() => setSearch('')}>
            <Ionicons name="close-circle" size={18} color={Colors.textMuted} />
          </Pressable>
        )}
      </View>
    </View>
  );

  return (
    <View style={styles.container}>
      <FlatList
          keyboardShouldPersistTaps="handled"
          data={barbers}
          keyExtractor={(item) => item._id}
          renderItem={renderBarber}
          ListHeaderComponent={renderHeader()}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={!!loading && !search}
              onRefresh={refreshBarbers}
              tintColor={Colors.secondary}
            />
          }
          ListEmptyComponent={loading ? (
            <ActivityIndicator color={Colors.secondary} />
          ) : error ? (
            <View style={styles.emptyState}>
              <Text style={styles.errorText}>{error}</Text>
              <Pressable style={styles.retryButton} onPress={refreshBarbers}>
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.emptyState}>
              <Ionicons name="people-outline" size={42} color={Colors.textMuted} />
              <Text style={styles.emptyTitle}>
                {search ? 'No matching barbers' : 'No barbers yet'}
              </Text>
              <Text style={styles.emptyText}>
                {search
                  ? 'Try searching with a different name or contact.'
                  : 'Add your first barber to start building your team.'}
              </Text>
            </View>
          )}
          ListFooterComponent={
            totalPages > 1 ? (
              <View style={styles.pagination}>
                <Pressable
                  disabled={page <= 1}
                  onPress={() => goToPage(page - 1)}
                  style={[styles.pageButton, page <= 1 && styles.disabledButton]}
                >
                  <Ionicons
                    name="chevron-back"
                    size={17}
                    color={page <= 1 ? Colors.textMuted : Colors.text}
                  />
                </Pressable>

                <Text style={styles.pageText}>
                  Page {page} of {totalPages}
                </Text>

                <Pressable
                  disabled={page >= totalPages}
                  onPress={() => goToPage(page + 1)}
                  style={[
                    styles.pageButton,
                    page >= totalPages && styles.disabledButton,
                  ]}
                >
                  <Ionicons
                    name="chevron-forward"
                    size={17}
                    color={page >= totalPages ? Colors.textMuted : Colors.text}
                  />
                </Pressable>
              </View>
            ) : null
          }
      />
    </View>
  );
};

const styles = StyleSheet.create({
  picker: { gap: 8, marginBottom: 16 },
  salon: { flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.surface, gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: Colors.border },
  selectedSalon: { borderColor: Colors.secondary },
  action: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 46, marginBottom: 12 },
  container: { flex: 1, backgroundColor: Colors.background },
  listContent: { padding: 20, paddingBottom: 35 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 22,
  },
  heading: { fontSize: 25, fontWeight: '700', color: Colors.text },
  subheading: { fontSize: 13, color: Colors.textSecondary, marginTop: 5 },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.primary,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: 10,
    gap: 5,
  },
  addButtonText: { color: Colors.white, fontSize: 12, fontWeight: '600' },
  summaryCard: {
    backgroundColor: Colors.surface,
    borderRadius: 14,
    padding: 17,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 27,
  },
  summaryIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryValue: { fontSize: 21, fontWeight: '700', color: Colors.text },
  summaryLabel: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 13,
  },
  sectionTitle: { fontSize: 17, fontWeight: '700', color: Colors.text },
  sectionCount: { fontSize: 12, color: Colors.textSecondary },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 13,
    marginBottom: 16,
    height: 48,
    gap: 9,
  },
  searchInput: { flex: 1, fontSize: 13, color: Colors.text },
  barberCard: {
    backgroundColor: Colors.surface,
    borderRadius: 14,
    padding: 15,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 12,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center' },
  avatar: {
    width: 49,
    height: 49,
    borderRadius: 25,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  avatarInitial: { fontSize: 19, fontWeight: '700', color: Colors.primary },
  barberInfo: { flex: 1 },
  barberName: { fontSize: 15, fontWeight: '700', color: Colors.text },
  barberPhone: { fontSize: 12, color: Colors.textSecondary, marginTop: 3 },
  statusRow: { flexDirection: 'row', alignItems: 'center', marginTop: 6, gap: 5 },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { fontSize: 11, color: Colors.textSecondary },
  cardDivider: { height: 1, backgroundColor: Colors.border, marginVertical: 14 },
  statsRow: { flexDirection: 'row', alignItems: 'center' },
  stat: { flex: 1 },
  statValue: { fontSize: 15, fontWeight: '700', color: Colors.text },
  statLabel: { fontSize: 11, color: Colors.textSecondary, marginTop: 4 },
  statDivider: {
    width: 1,
    height: 30,
    backgroundColor: Colors.border,
    marginHorizontal: 15,
  },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 30,
  },
  stateText: { color: Colors.textSecondary, marginTop: 12, fontSize: 13 },
  errorText: { color: Colors.error, textAlign: 'center', marginTop: 12, fontSize: 13 },
  retryButton: {
    marginTop: 16,
    backgroundColor: Colors.primary,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 9,
  },
  retryText: { color: Colors.white, fontWeight: '600' },
  emptyState: { alignItems: 'center', paddingVertical: 45, paddingHorizontal: 20 },
  emptyTitle: { color: Colors.text, fontSize: 15, fontWeight: '700', marginTop: 12 },
  emptyText: {
    color: Colors.textSecondary,
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 19,
    marginTop: 6,
  },
  pagination: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 22,
    paddingVertical: 20,
  },
  pageButton: {
    width: 36,
    height: 36,
    borderRadius: 9,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabledButton: { opacity: 0.45 },
  pageText: { fontSize: 12, fontWeight: '600', color: Colors.text },
});

export default OwnerStaffScreen;
