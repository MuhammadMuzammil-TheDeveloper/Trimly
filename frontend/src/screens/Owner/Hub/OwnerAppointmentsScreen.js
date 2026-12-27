import { ui, touch } from '../../../theme/luxury';

import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import AppointmentStatus from '../../../components/Owner/AppointmentStatus';
import {
  getCustomerName, getBarberName, getServiceName, formatDate, formatTime,
} from '../../../utils/ownerAppointments';
import Colors from '../../../constants/Colors';


const FILTERS = ['All', 'Upcoming', 'Completed', 'Cancelled'];

const getAppointmentDate = item =>
  formatDate(item.date || item.dateTime || item.startAt || item.startTime, 'short');

const getAppointmentTime = item => formatTime(item.startTime || item.dateTime || item.startAt);

const matchesFilter = (appointment, filter) => {
  const status = String(appointment.status || '').toUpperCase();

  if (filter === 'Completed') return status === 'COMPLETED';
  if (filter === 'Cancelled') {
    return ['CANCELLED', 'REJECTED'].includes(status);
  }

  if (filter === 'Upcoming') {
    return ['PENDING', 'CONFIRMED', 'ACCEPTED'].includes(status);
  }

  return true;
};

const EmptyState = ({ search }) => (
  <View style={styles.emptyState}>
    <View style={styles.emptyIcon}>
      <Ionicons
        name={search ? 'search-outline' : 'calendar-outline'}
        size={27}
        color={Colors.secondary}
      />
    </View>

    <Text style={styles.emptyTitle}>
      {search ? 'No matching appointments' : 'No appointments to show'}
    </Text>

    <Text style={styles.emptyDescription}>
      {search
        ? 'Try another customer name, barber or service.'
        : 'Appointments will appear here when they are available.'}
    </Text>
  </View>
);

const OwnerAppointmentsScreen = ({ navigation, route }) => {
  const appointments = Array.isArray(route.params?.appointments)
    ? route.params.appointments
    : [];

  const [activeFilter, setActiveFilter] = useState('All');
  const [search, setSearch] = useState('');

  const filteredAppointments = useMemo(() => {
    const query = search.trim().toLowerCase();

    return appointments.filter((appointment) => {
      if (!matchesFilter(appointment, activeFilter)) return false;
      if (!query) return true;

      const searchableText = [
        getCustomerName(appointment),
        getBarberName(appointment),
        getServiceName(appointment),
        appointment.status,
      ]
        .join(' ')
        .toLowerCase();

      return searchableText.includes(query);
    });
  }, [appointments, activeFilter, search]);

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.header}>
        <Pressable
          onPress={() => navigation.goBack()}
          style={touch(styles.backButton)}
        >
          <Ionicons name="arrow-back" size={21} color={Colors.text} />
        </Pressable>

        <View style={styles.headerText}>
          <Text style={styles.title}>Appointments</Text>
          <Text style={styles.subtitle}>Manage your salon bookings</Text>
        </View>
      </View>

      <View style={styles.searchContainer}>
        <Ionicons name="search-outline" size={19} color={Colors.textMuted} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search customer, barber or service"
          placeholderTextColor={Colors.textMuted}
          style={styles.searchInput}
          returnKeyType="search"
        />
        {search.length > 0 ? (
          <Pressable onPress={() => setSearch('')}>
            <Ionicons name="close-circle" size={18} color={Colors.textMuted} />
          </Pressable>
        ) : null}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filters}
      >
        {FILTERS.map((filter) => {
          const selected = activeFilter === filter;

          return (
            <Pressable
              key={filter}
              onPress={() => setActiveFilter(filter)}
              style={touch([
                styles.filterButton,
                selected && styles.filterButtonActive,
              ])}
            >
              <Text
                style={[
                  styles.filterText,
                  selected && styles.filterTextActive,
                ]}
              >
                {filter}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={styles.resultsHeader}>
        <Text style={styles.resultsTitle}>
          {activeFilter} appointments
        </Text>
        <Text style={styles.resultsCount}>
          {filteredAppointments.length} shown
        </Text>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
      >
        {filteredAppointments.length === 0 ? (
          <EmptyState search={search.length > 0} />
        ) : (
          filteredAppointments.map((appointment, index) => {

            return (
              <Pressable
                key={appointment._id || appointment.id || index}
                onPress={() =>
                  navigation.navigate('OwnerAppointmentDetails', {
                    appointment,
                  })
                }
                style={({ pressed }) => [
                  styles.appointmentCard,
                  pressed && styles.pressed,
                ]}
              >
                <View style={styles.cardTop}>
                  <View style={styles.dateBlock}>
                    <Ionicons
                      name="calendar-outline"
                      size={14}
                      color={Colors.secondary}
                    />
                    <Text style={styles.dateText}>
                      {getAppointmentDate(appointment)}
                    </Text>
                  </View>

                  <AppointmentStatus status={appointment.status} />
                </View>

                <Text style={styles.customerName}>
                  {getCustomerName(appointment)}
                </Text>

                <Text style={styles.serviceName} numberOfLines={1}>
                  {getServiceName(appointment)}
                </Text>

                <View style={styles.cardDivider} />

                <View style={styles.cardFooter}>
                  <View style={styles.metaItem}>
                    <Ionicons
                      name="time-outline"
                      size={14}
                      color={Colors.textMuted}
                    />
                    <Text style={styles.metaText}>
                      {getAppointmentTime(appointment)}
                    </Text>
                  </View>

                  <View style={styles.metaItem}>
                    <Ionicons
                      name="person-outline"
                      size={14}
                      color={Colors.textMuted}
                    />
                    <Text style={styles.metaText} numberOfLines={1}>
                      {getBarberName(appointment)}
                    </Text>
                  </View>

                  <Ionicons
                    name="chevron-forward"
                    size={17}
                    color={Colors.textMuted}
                  />
                </View>
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: { flex: 1, ...ui.canvas },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 15,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {
    marginLeft: 12,
  },
  title: {
    color: Colors.text,
    fontSize: 19,
    fontWeight: '700',
  },
  subtitle: {
    color: Colors.textMuted,
    fontSize: 11,
    marginTop: 3,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 17,
    marginTop: 17,
    paddingHorizontal: 13,
    height: 46,
    gap: 9,
    ...ui.field,
  },
  searchInput: {
    flex: 1,
    color: Colors.text,
    fontSize: 12,
    paddingVertical: 0,
  },
  filters: {
    paddingHorizontal: 17,
    paddingTop: 15,
    paddingBottom: 5,
    gap: 8,
  },
  filterButton: {
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    borderRadius: ui.radius.pill,
    minHeight: ui.minTouchSize,
    justifyContent: "center",
  },
  filterButtonActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  filterText: {
    color: Colors.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  filterTextActive: {
    color: Colors.white,
  },
  resultsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 17,
    paddingBottom: 11,
  },
  resultsTitle: {
    color: Colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  resultsCount: {
    color: Colors.textMuted,
    fontSize: 10,
  },
  listContent: {
    paddingHorizontal: 17,
    paddingBottom: 35,
    flexGrow: 1,
  },
  appointmentCard: { borderWidth: 1, borderColor: Colors.border, padding: 15, marginBottom: 11, ...ui.card },
  pressed: {
    opacity: 0.78,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dateBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dateText: {
    color: Colors.textSecondary,
    fontSize: 10,
    fontWeight: '600',
  },
  customerName: {
    color: Colors.text,
    fontSize: 15,
    fontWeight: '700',
    marginTop: 13,
  },
  serviceName: {
    color: Colors.textSecondary,
    fontSize: 11,
    marginTop: 4,
  },
  cardDivider: {
    height: 1,
    backgroundColor: Colors.background,
    marginVertical: 13,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flex: 1,
  },
  metaText: {
    color: Colors.textMuted,
    fontSize: 10,
    flexShrink: 1,
  },
  emptyState: {
    flex: 1,
    minHeight: 280,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 30,
  },
  emptyIcon: {
    width: 58,
    height: 58,
    borderRadius: 18,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  emptyTitle: {
    color: Colors.text,
    fontSize: 15,
    fontWeight: '700',
  },
  emptyDescription: {
    color: Colors.textMuted,
    fontSize: 11,
    lineHeight: 17,
    textAlign: 'center',
    marginTop: 7,
  },
});

export default OwnerAppointmentsScreen;
