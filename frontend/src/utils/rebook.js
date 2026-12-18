import { Alert } from 'react-native';
import salonService from '../services/salonService';
import navigationRef from '../navigation/navigationRef';
import useAuthStore from '../store/useAuthStore';
import { karachiDate } from './bookingUtils';

const explore = (screen, params) => navigationRef.navigate('Customer', {
  screen: 'CustomerTabs',
  params: { screen: 'Explore', params: { screen, params, initial: false } },
});

// Reopens the slot picker for a refused, expired or lost booking. Prices and
// services are read again, and nothing is submitted automatically.
export async function openRebook(rebook, token, current = () => true) {
  const salonId = rebook?.salonId?._id || rebook?.salonId;
  if (!salonId || !token || !current()) {
    Alert.alert('Rebook', 'Choose a salon in Explore to book again.');
    return false;
  }
  const who = () => {
    const auth = useAuthStore?.getState?.();
    if (!auth) return '';
    return auth.token ? auth.user?._id || auth.user?.id || auth.token : null;
  };
  const account = who();
  if (account === null) return false;
  try {
    const [salon, services] = await Promise.all([
      salonService.getSalonDetails(salonId, token),
      salonService.getSalonServices(salonId, token),
    ]);
    if (who() !== account || !current()) return false;
    if ((salon?._id || salon?.id) !== salonId) throw new Error('Wrong salon.');
    const wanted = (rebook.serviceIds || []).map(id => String(id?._id || id));
    const selectedServices = (Array.isArray(services) ? services : [])
      .filter(service => service.isActive !== false && wanted.includes(String(service._id || service.id)));
    if (!wanted.length || selectedServices.length !== wanted.length) {
      explore('SalonDetails', { branchId: salonId });
      Alert.alert('Choose services again', 'Some of the earlier services are no longer offered.');
      return true;
    }
    const sum = key => selectedServices.reduce((total, service) => total + Number(service[key] || 0), 0);
    const date = String(rebook.date || '').slice(0, 10);
    explore('BookingDetails', {
      branchId: salonId,
      salon,
      selectedServices,
      totalAmount: sum('price'),
      totalDuration: sum('durationMinutes'),
      preselectBarberId: rebook.barberId || undefined,
      preselectDate: date >= karachiDate() ? date : undefined,
    });
    return true;
  } catch (error) {
    if (who() !== account || !current()) return false;
    Alert.alert('Rebook', error.response?.data?.error?.message || error.response?.data?.message ||
      'Unable to load the salon. Please try again.');
    return false;
  }
}
