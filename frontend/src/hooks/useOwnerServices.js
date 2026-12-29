import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';

import useAuthStore from '../store/useAuthStore';
import ownerService from '../services/ownerService';

import useSalonForm from './useSalonForm';
import useOwnerSalonStore, { activeSalonId } from '../store/useOwnerSalonStore';
import { accountOf } from '../utils/bookingUtils';
import { messageOf } from '../utils/responseUtils';
import { getCategoryName, validAmount, serviceErrors } from '../utils/ownerServiceForm';
import { friendlyMessage, toast } from '../utils/toast';

export default function useOwnerServices({ account, salonId }) {
  const [services, setServices] = useState([]);
  const [activeCategory, setActiveCategory] = useState(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [modalVisible, setModalVisible] = useState(false);
  const [serviceName, setServiceName] = useState('');
  const [servicePrice, setServicePrice] = useState('');
  const [serviceDuration, setServiceDuration] = useState('');
  const [serviceCategory, setServiceCategory] = useState('');
  const [serviceCategories, setCategories] = useState([]);
  const [categoryError, setCategoryError] = useState('');
  const [history, setHistory] = useState(null);
  const generation = useRef(0);
  const categories = [null, ...new Set(services.map(s => getCategoryName(s.category)))];

  const [formErrors, setFormErrors] = useState({});

  const [editingService, setEditingService] = useState(null);
  const [editPrice, setEditPrice] = useState('');
  const [editPriceError, setEditPriceError] = useState('');
  const [editPriceVisible, setEditPriceVisible] = useState(false);
  const [updatingPrice, setUpdatingPrice] = useState(false);

  const mounted = useRef(false);
  const writing = useRef(false);
  const current = useCallback(() => {
    const auth = useAuthStore.getState();
    return mounted.current && !!account && accountOf(auth) === account && !!auth.token &&
      activeSalonId(useOwnerSalonStore.getState()) === salonId;
  }, [account, salonId]);

  const fetchServices = useCallback(async (isRefresh = false) => {
    if (!salonId || !current()) return false;
    const version = ++generation.current;
    const latest = () => current() && version === generation.current;
    setRefreshing(isRefresh);
    setLoading(!isRefresh);
    setLoadError('');
    setCategoryError('');

    try {
      const token = useAuthStore.getState().token;
      const [catalog, categoryResult] = await Promise.allSettled([
        ownerService.getServices(token, salonId),
        ownerService.getCategories(token, salonId),
      ]);
      if (!latest()) return false;
      const options = categoryResult.status === 'fulfilled' ? categoryResult.value : [];
      setCategories(options);
      if (categoryResult.status === 'rejected') {
        setCategoryError(messageOf(categoryResult.reason, 'Could not load categories.'));
      }
      if (catalog.status === 'rejected') throw catalog.reason;
      const items = [...catalog.value.services];
      for (let page = 2; page <= catalog.value.totalPages; page++) {
        const next = await ownerService.getServices(useAuthStore.getState().token, salonId, page);
        if (!latest()) return false;
        items.push(...next.services);
      }
      setServices([...new Map(items.map(item => [item._id, item])).values()]);
      setActiveCategory(previous => items.some(s => getCategoryName(s.category) === previous)
        ? previous : null);
      return true;
    } catch (error) {
      if (latest()) setLoadError(messageOf(error, 'Unable to load services.'));
      return false;
    } finally {
      if (latest()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [current, salonId]);

  useEffect(() => {
    mounted.current = true;
    fetchServices();
    return () => {
      mounted.current = false;
      generation.current++;
    };
  }, [fetchServices]);

  const openAddService = () => {
    setServiceCategory(serviceCategories[0]?._id || '');
    setModalVisible(true);
  };

  const closeModal = () => {
    if (submitting) return;

    setModalVisible(false);
    setServiceName('');
    setServicePrice('');
    setServiceDuration('');
    setServiceCategory('');
    setFormErrors({});
  };

  const validateForm = () => {
    const errors = serviceErrors({ serviceName, servicePrice, serviceDuration, serviceCategories, serviceCategory });

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  // P4-39: a discount set from a suggestion stays until removed here (0 clears it).
  const [removingDiscount, setRemovingDiscount] = useState('');
  const removeDiscount = (service) => {
    Alert.alert('Remove discount?', `${service.name} will no longer show ${service.discountPercentage}% off.`, [
      { text: 'Keep', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: async () => {
        if (writing.current || !current() || !salonId || loading || refreshing || loadError) return;
        writing.current = true;
        setRemovingDiscount(service._id);
        try {
          await ownerService.updateServiceDiscount(service._id, 0, useAuthStore.getState().token, salonId);
          if (!current()) return;
          const reloaded = await fetchServices();
          if (current()) toast.success(reloaded ? 'Discount removed.' : 'Discount removed. Refresh the list to see it.');
        } catch (error) {
          if (!current()) return;
          toast.error(friendlyMessage(error, "Couldn't remove the discount. Please try again."));
          fetchServices();
        } finally {
          writing.current = false;
          setRemovingDiscount('');
        }
      } },
    ]);
  };

  const [deletingService, setDeletingService] = useState('');
  const deleteService = (service) => {
    Alert.alert('Delete service?', `${service.name} will be removed from your menu. Customers cannot book it again.`, [
      { text: 'Keep', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        if (writing.current || !current() || !salonId || loading || refreshing || loadError) return;
        writing.current = true;
        setDeletingService(service._id);
        try {
          await ownerService.deleteService(service._id, useAuthStore.getState().token, salonId);
          if (!current()) return;
          const reloaded = await fetchServices();
          if (current()) toast.success(reloaded ? 'Service deleted.' : 'Service deleted. Refresh the list to see it.');
        } catch (error) {
          if (!current()) return;
          toast.error(friendlyMessage(error, "Couldn't delete the service. Please try again."));
          fetchServices();
        } finally {
          writing.current = false;
          if (current()) setDeletingService('');
        }
      } },
    ]);
  };

  const saveChange = async (isEdit) => {
    if (writing.current || !current() || !salonId || loading || refreshing || loadError) return;
    writing.current = true;
    const setBusy = isEdit ? setUpdatingPrice : setSubmitting;
    setBusy(true);
    const token = useAuthStore.getState().token;
    try {
      if (isEdit) {
        await ownerService.updateServicePrice(editingService._id, Number(editPrice), token, salonId);
      } else {
        await ownerService.createService({
          name: serviceName.trim(),
          categoryId: serviceCategories.length ? serviceCategory : undefined,
          price: Number(servicePrice),
          durationMinutes: Number(serviceDuration),
        }, token, salonId);
      }
      if (!current()) return;
      if (isEdit) closePriceEditor();
      else {
        closeModal();
        setActiveCategory(null);
      }
      const reloaded = await fetchServices();
      if (!current()) return;
      if (!reloaded) {
        Alert.alert('Change saved', 'Refresh the list to see your change. Do not submit it again.');
      } else if (isEdit) {
        toast.success('Changes saved successfully.');
      } else {
        toast.success('Service added successfully.');
      }
    } catch (error) {
      if (!current()) return;
      const status = error?.response?.status;
      if (!status || status >= 500 || status === 408) {
        // A lost response can follow a successful write. Never repeat it automatically.
        if (isEdit) closePriceEditor();
        else closeModal();
        Alert.alert('Check your menu', 'We could not confirm the change. Check the service and its history before trying again.');
        await fetchServices();
      } else if (isEdit) {
        setEditPriceError(messageOf(error, 'Unable to update the service price.'));
      } else {
        toast.error(friendlyMessage(error, "Couldn't add the service. Check the details."));
      }
    } finally {
      writing.current = false;
      if (current()) setBusy(false);
    }
  };

  const handleAddService = () => {
    if (!submitting && validateForm()) return saveChange(false);
  };

  const openPriceEditor = (service) => {
    const currentPrice = service.price ?? service.basePrice ?? '';

    setEditingService(service);
    setEditPrice(String(currentPrice));
    setEditPriceError('');
    setEditPriceVisible(true);
  };

  const closePriceEditor = () => {
    if (updatingPrice) return;

    setEditPriceVisible(false);
    setEditingService(null);
    setEditPrice('');
    setEditPriceError('');
  };

  const handleUpdatePrice = async () => {
    if (updatingPrice || !editingService) return;

    const price = Number(editPrice);

    if (!validAmount(editPrice, 50, 50000)) {
      setEditPriceError('Enter a whole price from Rs 50 to Rs 50,000.');
      return;
    }

    if (price === Number(editingService?.price ?? editingService?.basePrice)) {
      setEditPriceError('The price has not changed.');
      return;
    }
    setEditPriceError('');
    return saveChange(true);
  };

  useSalonForm({
    open: modalVisible || editPriceVisible || !!history,
    dirty: (modalVisible && (!!(serviceName || servicePrice || serviceDuration) ||
      serviceCategory !== (serviceCategories[0]?._id || ''))) ||
      (editPriceVisible && editPrice !== String(editingService?.price ?? editingService?.basePrice ?? '')),
    busy: submitting || updatingPrice || !!removingDiscount || !!deletingService,
    close: () => { closeModal(); closePriceEditor(); setHistory(null); },
  });

  const saveDisabled = updatingPrice || Number(editPrice) === editingService?.price;
  // If the categories could not be read, adding waits: the owner must not file a service blindly.
  const addDisabled = loading || refreshing || !!loadError || !!categoryError;
  const filteredServices =
    activeCategory === null
      ? services
      : services.filter(service => getCategoryName(service.category) === activeCategory);

  const activeCount = services.filter(
    (service) => service.isActive !== false && service.active !== false
  ).length;

  return {
    services, activeCategory, setActiveCategory, loading, refreshing, submitting, loadError,
    modalVisible, openAddService, serviceName, setServiceName, servicePrice, setServicePrice,
    serviceDuration, setServiceDuration, serviceCategory, setServiceCategory, serviceCategories,
    categoryError, history, setHistory, categories, formErrors, setFormErrors, editingService,
    editPrice, setEditPrice, editPriceError, setEditPriceError, editPriceVisible, updatingPrice,
    current, fetchServices, closeModal, removingDiscount, removeDiscount, deletingService, deleteService, handleAddService,
    openPriceEditor, closePriceEditor, handleUpdatePrice, saveDisabled, addDisabled,
    filteredServices, activeCount,
  };
}
