
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';

import Colors from '../../../constants/Colors';
import useAuthStore from '../../../store/useAuthStore';
import ownerService from '../../../services/ownerService';

import PriceHistory from './PriceHistory';
import useSalonForm from '../../../hooks/useSalonForm';
import useOwnerSalonStore, { activeSalonId } from '../../../store/useOwnerSalonStore';
import { accountOf } from '../../../utils/bookingUtils';
import { messageOf } from '../../../utils/responseUtils';

const validAmount = (value, min, max) =>
  /^\d+$/.test(value.trim()) && Number(value) >= min && Number(value) <= max;

function SalonPicker({ salonId }) {
  const { salons, loaded, loading, error, load, select } = useOwnerSalonStore();
  if ((loading || (!loaded && !error)) && !salons.length) return <ActivityIndicator color={Colors.secondary} />;
  if (!salons.length) {
    return (
      <View style={styles.stateContainer}>
        <Text style={styles.stateText}>{error || 'No approved salon is available yet.'}</Text>
        <TouchableOpacity style={styles.retryButton} onPress={() => load()}>
          <Text style={styles.retryButtonText}>Try again</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.salonPicker}>
      <Text style={styles.detailLabel}>{salonId ? 'SALON' : 'CHOOSE A SALON TO MANAGE PRICES'}</Text>
      {salons.map(salon => {
        const selected = salon._id === salonId;
        const location = [salon.address, salon.area, salon.city].filter(Boolean).join(', ');
        return (
          <TouchableOpacity key={salon._id} accessibilityRole="radio"
            accessibilityState={{ checked: selected }} onPress={() => select(salon._id)}
            style={[styles.salonRow, selected && styles.selectedSalon]}>
            <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={19}
              color={selected ? Colors.secondary : Colors.textSecondary} />
            <View style={styles.sectionHeading}>
              <Text style={styles.serviceName}>{salon.name}</Text>
              {!!location && <Text style={styles.serviceCategory}>{location}</Text>}
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const getCategoryName = (category) => {
  if (typeof category === 'string') {
    return category;
  }

  if (category && typeof category === 'object') {
    return category.name || 'Uncategorized';
  }

  return 'Uncategorized';
};

const formatPrice = (price) => {
  const value = Number(price);
  return Number.isFinite(value) ? value.toLocaleString('en-US') : '—';
};

export default function OwnerServicesScreen({ navigation }) {
  const account = useAuthStore(accountOf);
  const signedIn = useAuthStore(state => !!state.token);
  const salonId = useOwnerSalonStore(activeSalonId);
  const load = useOwnerSalonStore(state => state.load);

  useEffect(() => {
    if (account && signedIn && !useOwnerSalonStore.getState().loaded) load();
  }, [account, signedIn, load]);

  // Discard forms, history and cached rows synchronously when their owner or salon changes.
  return <ServiceMenu key={account + '/' + salonId + '/' + signedIn}
    account={account} salonId={salonId} navigation={navigation} />;
}

function ServiceMenu({ account, salonId, navigation }) {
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
    const errors = {};
    const name = serviceName.trim();

    if (!name) {
      errors.name = 'Service name is required.';
    } else if (name.length < 3 || name.length > 100) {
      errors.name = 'Name must be between 3 and 100 characters.';
    }

    if (!servicePrice.trim()) {
      errors.price = 'Price is required.';
    } else if (!validAmount(servicePrice, 50, 50000)) {
      errors.price = 'Enter a whole price from Rs 50 to Rs 50,000.';
    }

    if (!serviceDuration.trim()) {
      errors.duration = 'Duration is required.';
    } else if (!validAmount(serviceDuration, 5, 240)) {
      errors.duration = 'Enter 5–240 whole minutes.';
    }

    // With no categories set up, the service goes under the default "General" category.
    if (serviceCategories.length && !serviceCategories.some(c => c._id === serviceCategory)) {
      errors.category = 'Select a valid category.';
    }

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
          if (current() && !reloaded) Alert.alert('Discount removed', 'Refresh the list to see your change.');
        } catch (error) {
          if (!current()) return;
          Alert.alert('Discount not removed', messageOf(error, 'Please refresh and try again.'));
          fetchServices();
        } finally {
          writing.current = false;
          setRemovingDiscount('');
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
        Alert.alert('Price updated', 'The new price applies to future bookings.');
      } else {
        Alert.alert('Service added', 'Your service has been added to the menu.');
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
        Alert.alert('Unable to add service', messageOf(error, 'Check the service details.'));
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
    busy: submitting || updatingPrice || !!removingDiscount,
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

  const renderService = (service) => {
    const name = service.name || service.serviceName || 'Unnamed service';
    const category = getCategoryName(service.category);
    const price = service.price ?? service.basePrice;
    const duration = service.duration ?? service.durationMinutes;
    const isActive = service.isActive !== false && service.active !== false;

    return (
      <View key={service._id || service.id || name} style={styles.serviceCard}>
        <View style={styles.serviceTopRow}>
          <View style={styles.serviceIcon}>
            <MaterialCommunityIcons
              name={
                category.toLowerCase() === 'beard'
                  ? 'face-man'
                  : category.toLowerCase() === 'packages'
                    ? 'star-four-points-outline'
                    : 'content-cut'
              }
              size={21}
              color={Colors.secondary}
            />
          </View>

          <View style={styles.serviceInfo}>
            <Text style={styles.serviceName}>{name}</Text>
            <Text style={styles.serviceCategory}>{category}</Text>
          </View>

          <View
            style={[
              styles.statusPill,
              !isActive && styles.statusPillInactive,
            ]}
          >
            <View
              style={[
                styles.statusDot,
                !isActive && styles.statusDotInactive,
              ]}
            />
            <Text
              style={[
                styles.statusText,
                !isActive && styles.statusTextInactive,
              ]}
            >
              {isActive ? 'Active' : 'Inactive'}
            </Text>
          </View>
        </View>

        <View style={styles.serviceDivider} />

        <View style={styles.serviceBottomRow}>
          <View style={styles.serviceDetail}>
            <Text style={styles.detailLabel}>BASE PRICE</Text>
            <Text style={styles.priceValue}>
              Rs. {formatPrice(price)}
            </Text>
          </View>

          <View style={styles.serviceDetail}>
            <Text style={styles.detailLabel}>DURATION</Text>
            <Text style={styles.durationValue}>
              <Ionicons
                name="time-outline"
                size={13}
                color={Colors.textSecondary}
              />{' '}
              {duration ?? '—'} min
            </Text>
          </View>

          <TouchableOpacity
            style={[styles.editPriceButton, refreshing && { opacity: 0.45 }]}
            disabled={refreshing}
            onPress={() => openPriceEditor(service)}
            activeOpacity={0.8}
          >
            <Ionicons
              name="create-outline"
              size={15}
              color={Colors.secondary}
            />
            <Text style={styles.editPriceButtonText}>Edit price</Text>
          </TouchableOpacity>
        </View>
        {service.discountPercentage > 0 && (
          <View style={styles.discountRow}>
            <Text style={styles.discountText}>{service.discountPercentage}% discount set</Text>
            <TouchableOpacity accessibilityRole="button" disabled={refreshing || !!removingDiscount}
              onPress={() => removeDiscount(service)} style={{ paddingVertical: 8, paddingLeft: 12 }}>
              <Text style={styles.editPriceButtonText}>{removingDiscount === service._id ? 'Removing…' : 'Remove discount'}</Text>
            </TouchableOpacity>
          </View>
        )}
        <TouchableOpacity onPress={() => setHistory(service)} disabled={refreshing} accessibilityRole="button"
          style={{ paddingVertical: 12, alignSelf: 'flex-end' }}>
          <Text style={styles.editPriceButtonText}>View price history</Text>
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <StatusBar
        barStyle="light-content"
        backgroundColor={Colors.backgroundDark}
      />

      <View style={styles.header}>
        <TouchableOpacity accessibilityLabel="Back" accessibilityRole="button"
          style={styles.headerIcon} onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={22} color={Colors.textLight} />
        </TouchableOpacity>
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.headerEyebrow}>SALON MANAGEMENT</Text>
          <Text style={styles.headerTitle}>Services & Pricing</Text>
        </View>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={salonId ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => fetchServices(true)}
            tintColor={Colors.secondary}
          />
        ) : undefined}
        contentContainerStyle={styles.scrollContent}
      >
        <SalonPicker salonId={salonId} />
        {!!salonId && <>
        <View style={styles.summaryCard}>
          <View style={styles.summaryTopRow}>
            <View>
              <Text style={styles.summaryEyebrow}>YOUR MENU</Text>
              <Text style={styles.summaryTitle}>Services</Text>
            </View>

            <View style={styles.summaryIcon}>
              <MaterialCommunityIcons
                name="scissors-cutting"
                size={27}
                color={Colors.accent}
              />
            </View>
          </View>

          <View style={styles.summaryDivider} />

          <View style={styles.summaryStats}>
            <View>
              <Text style={styles.summaryValue}>{services.length}</Text>
              <Text style={styles.summaryLabel}>Total services</Text>
            </View>

            <View style={styles.summaryStatDivider} />

            <View>
              <Text style={styles.summaryValue}>{activeCount}</Text>
              <Text style={styles.summaryLabel}>Active services</Text>
            </View>
          </View>
        </View>

        <View style={styles.sectionHeader}>
          <View style={styles.sectionHeading}>
            <Text style={styles.sectionTitle}>Your services</Text>
            <Text style={styles.sectionSubtitle}>
              Manage your salon menu and pricing
            </Text>
          </View>

          <TouchableOpacity
            style={[styles.addButton, addDisabled && { opacity: 0.45 }]}
            disabled={addDisabled}
            onPress={() => {
              setServiceCategory(serviceCategories[0]?._id || '');
              setModalVisible(true);
            }}
            activeOpacity={0.8}
          >
            <Ionicons name="add" size={18} color={Colors.white} />
            <Text style={styles.addButtonText}>Add service</Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.categoryList}
        >
          {categories.map((category) => {
            const selected = activeCategory === category;

            return (
              <TouchableOpacity
                key={category === null ? 'all' : 'category-' + category}
                onPress={() => setActiveCategory(category)}
                activeOpacity={0.8}
                style={[
                  styles.categoryChip,
                  selected && styles.categoryChipActive,
                ]}
              >
                <Text
                  style={[
                    styles.categoryText,
                    selected && styles.categoryTextActive,
                  ]}
                >
                  {category ?? 'All'}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {!!categoryError && !loadError && !loading && (
          <View style={styles.categoryWarning}>
            <Text style={styles.stateText}>{categoryError}</Text>
            <TouchableOpacity disabled={refreshing} onPress={() => fetchServices(true)} style={styles.retryButton}>
              <Text style={styles.retryButtonText}>Reload categories</Text>
            </TouchableOpacity>
          </View>
        )}
        {loading ? (
          <View style={styles.stateContainer}>
            <ActivityIndicator size="large" color={Colors.secondary} />
            <Text style={styles.stateText}>Loading services...</Text>
          </View>
        ) : loadError ? (
          <View style={styles.stateContainer}>
            <Ionicons
              name="alert-circle-outline"
              size={30}
              color={Colors.error}
            />
            <Text style={styles.stateError}>{loadError}</Text>
            <TouchableOpacity
              style={styles.retryButton}
              onPress={() => fetchServices()}
            >
              <Text style={styles.retryButtonText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : filteredServices.length === 0 ? (
          <View style={styles.stateContainer}>
            <MaterialCommunityIcons
              name="content-cut"
              size={32}
              color={Colors.textMuted}
            />
            <Text style={styles.stateTitle}>
              {services.length === 0
                ? 'No services added yet'
                : 'No services in this category'}
            </Text>
            <Text style={styles.stateText}>
              {services.length === 0
                ? 'Add your first service to build your salon menu.'
                : 'Try selecting another category.'}
            </Text>
          </View>
        ) : (
          <View style={styles.serviceList}>
            {filteredServices.map(renderService)}
          </View>
        )}

        <View style={styles.noteCard}>
          <Ionicons
            name="information-circle-outline"
            size={19}
            color={Colors.secondary}
          />
          <Text style={styles.noteText}>
            Service information is loaded from your salon account. Changes
            will appear here after the server confirms them.
          </Text>
        </View>
        </>}
      </ScrollView>

      {!!history && <PriceHistory branchId={salonId} current={current} service={history} close={() => setHistory(null)} />}
      {/* Add Service Modal */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={closeModal}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <TouchableOpacity
            style={styles.modalBackdrop}
            activeOpacity={1}
            onPress={closeModal}
          />

          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.modalScroll}
          >
            <View style={styles.modalContent}>
              <View style={styles.modalHandle} />

              <View style={styles.modalHeader}>
                <View style={styles.sectionHeading}>
                  <Text style={styles.modalEyebrow}>EXPAND YOUR MENU</Text>
                  <Text style={styles.modalTitle}>Add a service</Text>
                </View>

                <TouchableOpacity
                  style={styles.closeButton}
                  onPress={closeModal}
                  disabled={submitting}
                >
                  <Ionicons
                    name="close"
                    size={20}
                    color={Colors.textSecondary}
                  />
                </TouchableOpacity>
              </View>

              <Text style={styles.inputLabel}>SERVICE NAME</Text>
              <TextInput
                editable={!submitting}
                value={serviceName}
                onChangeText={(value) => {
                  setServiceName(value);
                  setFormErrors((previous) => ({
                    ...previous,
                    name: '',
                  }));
                }}
                placeholder="e.g. Premium Haircut"
                placeholderTextColor={Colors.textMuted}
                maxLength={100}
                style={[
                  styles.input,
                  formErrors.name && styles.inputError,
                ]}
              />
              {!!formErrors.name && (
                <Text style={styles.errorText}>{formErrors.name}</Text>
              )}

              <Text style={styles.inputLabel}>CATEGORY</Text>
              {!serviceCategories.length && (
                <View style={[styles.modalCategory, styles.modalCategoryActive, { alignSelf: 'flex-start' }]}>
                  <Text style={[styles.modalCategoryText, styles.modalCategoryTextActive]}>General</Text>
                </View>
              )}
              <View style={styles.modalCategories}>
                {serviceCategories.map((category) => {
                  const selected = serviceCategory === category._id;

                  return (
                    <TouchableOpacity
                      disabled={submitting}
                      key={category._id}
                      onPress={() => setServiceCategory(category._id)}
                      style={[
                        styles.modalCategory,
                        selected && styles.modalCategoryActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.modalCategoryText,
                          selected && styles.modalCategoryTextActive,
                        ]}
                      >
                        {category.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {!!formErrors.category && <Text style={styles.errorText}>{formErrors.category}</Text>}
              <View style={styles.inputRow}>
                <View style={styles.inputColumn}>
                  <Text style={styles.inputLabel}>PRICE (PKR)</Text>
                  <TextInput
                    editable={!submitting}
                    value={servicePrice}
                    onChangeText={(value) => {
                      setServicePrice(value);
                      setFormErrors((previous) => ({
                        ...previous,
                        price: '',
                      }));
                    }}
                    placeholder="800"
                    placeholderTextColor={Colors.textMuted}
                    keyboardType="number-pad"
                    style={[
                      styles.input,
                      formErrors.price && styles.inputError,
                    ]}
                  />
                  {!!formErrors.price && (
                    <Text style={styles.errorText}>{formErrors.price}</Text>
                  )}
                </View>

                <View style={styles.inputColumn}>
                  <Text style={styles.inputLabel}>DURATION (MIN)</Text>
                  <TextInput
                    editable={!submitting}
                    value={serviceDuration}
                    onChangeText={(value) => {
                      setServiceDuration(value);
                      setFormErrors((previous) => ({
                        ...previous,
                        duration: '',
                      }));
                    }}
                    placeholder="30"
                    placeholderTextColor={Colors.textMuted}
                    keyboardType="number-pad"
                    style={[
                      styles.input,
                      formErrors.duration && styles.inputError,
                    ]}
                  />
                  {!!formErrors.duration && (
                    <Text style={styles.errorText}>
                      {formErrors.duration}
                    </Text>
                  )}
                </View>
              </View>

              <TouchableOpacity
                style={[
                  styles.submitButton,
                  submitting && styles.submitButtonDisabled,
                ]}
                disabled={submitting}
                onPress={handleAddService}
                activeOpacity={0.85}
              >
                {submitting ? (
                  <ActivityIndicator color={Colors.white} />
                ) : (
                  <>
                    <Text style={styles.submitButtonText}>Add service</Text>
                    <Ionicons
                      name="arrow-forward"
                      size={17}
                      color={Colors.white}
                    />
                  </>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.cancelButton}
                onPress={closeModal}
                disabled={submitting}
              >
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* Edit Price Modal */}
      <Modal
        visible={editPriceVisible}
        transparent
        animationType="slide"
        onRequestClose={closePriceEditor}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <TouchableOpacity
            style={styles.modalBackdrop}
            activeOpacity={1}
            onPress={closePriceEditor}
          />

          <View style={styles.priceModalContent}>
            <View style={styles.modalHandle} />

            <View style={styles.modalHeader}>
              <View style={styles.sectionHeading}>
                <Text style={styles.modalEyebrow}>SERVICE PRICING</Text>
                <Text style={styles.modalTitle}>Edit price</Text>
                {!!editingService && (
                  <Text style={styles.editingServiceName}>
                    {editingService.name ||
                      editingService.serviceName ||
                      'Service'}
                  </Text>
                )}
              </View>

              <TouchableOpacity
                style={styles.closeButton}
                onPress={closePriceEditor}
                disabled={updatingPrice}
              >
                <Ionicons
                  name="close"
                  size={20}
                  color={Colors.textSecondary}
                />
              </TouchableOpacity>
            </View>

            <Text style={styles.inputLabel}>NEW PRICE (PKR)</Text>
            <TextInput
              value={editPrice}
              onChangeText={(value) => {
                setEditPrice(value);
                setEditPriceError('');
              }}
              placeholder="Enter new price"
              placeholderTextColor={Colors.textMuted}
              keyboardType="number-pad"
              editable={!updatingPrice}
              style={[
                styles.input,
                editPriceError && styles.inputError,
              ]}
            />

            {!!editPriceError && (
              <Text style={styles.errorText}>{editPriceError}</Text>
            )}

            <TouchableOpacity
              style={[
                styles.submitButton,
                saveDisabled && styles.submitButtonDisabled,
              ]}
              disabled={saveDisabled}
              onPress={handleUpdatePrice}
              activeOpacity={0.85}
            >
              {updatingPrice ? (
                <ActivityIndicator color={Colors.white} />
              ) : (
                <>
                  <Text style={styles.submitButtonText}>Save price</Text>
                  <Ionicons
                    name="checkmark"
                    size={17}
                    color={Colors.white}
                  />
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.cancelButton}
              onPress={closePriceEditor}
              disabled={updatingPrice}
            >
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  discountRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 },
  discountText: { color: Colors.textSecondary, fontSize: 13, fontWeight: '600' },
  safeArea: {
    flex: 1,
    backgroundColor: Colors.backgroundDark,
  },
  header: {
    minHeight: 76,
    paddingHorizontal: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerEyebrow: {
    color: Colors.textMuted,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 2,
    marginBottom: 5,
  },
  headerTitle: {
    color: Colors.textLight,
    fontSize: 22,
    fontWeight: '700',
  },
  headerIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: Colors.surfaceDark,
    borderWidth: 1,
    borderColor: Colors.borderDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    flexGrow: 1,
    backgroundColor: Colors.background,
    paddingHorizontal: 18,
    paddingTop: 22,
    paddingBottom: 35,
  },
  summaryCard: {
    backgroundColor: Colors.primary,
    borderRadius: 19,
    padding: 20,
    marginBottom: 27,
  },
  summaryTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  summaryEyebrow: {
    color: Colors.accent,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1.8,
  },
  summaryTitle: {
    color: Colors.textLight,
    fontSize: 24,
    fontWeight: '700',
    marginTop: 5,
  },
  summaryIcon: {
    width: 48,
    height: 48,
    borderRadius: 15,
    backgroundColor: Colors.surfaceDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  summaryDivider: {
    height: 1,
    backgroundColor: Colors.borderDark,
    marginVertical: 18,
  },
  summaryStats: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 28,
  },
  summaryValue: {
    color: Colors.textLight,
    fontSize: 22,
    fontWeight: '700',
  },
  summaryLabel: {
    color: Colors.textMuted,
    fontSize: 10,
    marginTop: 4,
  },
  summaryStatDivider: {
    height: 35,
    width: 1,
    backgroundColor: Colors.borderDark,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
    gap: 10,
  },
  sectionHeading: {
    flex: 1,
  },
  sectionTitle: {
    color: Colors.text,
    fontSize: 17,
    fontWeight: '700',
  },
  sectionSubtitle: {
    color: Colors.textSecondary,
    fontSize: 10,
    marginTop: 4,
  },
  addButton: {
    backgroundColor: Colors.primary,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  addButtonText: {
    color: Colors.white,
    fontSize: 11,
    fontWeight: '700',
  },
  salonPicker: { gap: 8, marginBottom: 16 },
  salonRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    padding: 12, borderRadius: 14, borderWidth: 1,
    borderColor: Colors.border, backgroundColor: Colors.surface,
  },
  selectedSalon: { borderColor: Colors.secondary },
  categoryWarning: { gap: 10, alignItems: 'center', marginBottom: 14 },
  categoryList: {
    gap: 8,
    paddingBottom: 17,
  },
  categoryChip: {
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    paddingHorizontal: 17,
    paddingVertical: 9,
    borderRadius: 20,
  },
  categoryChipActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  categoryText: {
    color: Colors.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  categoryTextActive: {
    color: Colors.white,
  },
  serviceList: {
    gap: 11,
  },
  serviceCard: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 16,
    padding: 15,
  },
  serviceTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  serviceIcon: {
    width: 43,
    height: 43,
    borderRadius: 13,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  serviceInfo: {
    flex: 1,
  },
  serviceName: {
    color: Colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  serviceCategory: {
    color: Colors.textSecondary,
    fontSize: 10,
    marginTop: 4,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#E8F2EA',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  statusPillInactive: {
    backgroundColor: Colors.surfaceSecondary,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.success,
  },
  statusDotInactive: {
    backgroundColor: Colors.textMuted,
  },
  statusText: {
    color: Colors.success,
    fontSize: 9,
    fontWeight: '700',
  },
  statusTextInactive: {
    color: Colors.textSecondary,
  },
  serviceDivider: {
    height: 1,
    backgroundColor: Colors.border,
    marginVertical: 14,
  },
  serviceBottomRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 14,
  },
  editPriceButton: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 9,
    backgroundColor: Colors.surfaceSecondary,
  },
  editPriceButtonText: {
    color: Colors.secondary,
    fontSize: 10,
    fontWeight: '700',
  },
  serviceDetail: {
    gap: 5,
  },
  detailLabel: {
    color: Colors.textMuted,
    fontSize: 8,
    fontWeight: '700',
    letterSpacing: 1,
  },
  priceValue: {
    color: Colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  durationValue: {
    color: Colors.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
  stateContainer: {
    backgroundColor: Colors.surface,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 28,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  stateTitle: {
    color: Colors.text,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
  },
  stateText: {
    color: Colors.textSecondary,
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
  stateError: {
    color: Colors.error,
    fontSize: 12,
    textAlign: 'center',
  },
  retryButton: {
    backgroundColor: Colors.primary,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 9,
    marginTop: 4,
  },
  retryButtonText: {
    color: Colors.white,
    fontSize: 11,
    fontWeight: '700',
  },
  noteCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: Colors.surfaceSecondary,
    padding: 14,
    borderRadius: 13,
    marginTop: 18,
  },
  noteText: {
    flex: 1,
    color: Colors.textSecondary,
    fontSize: 10,
    lineHeight: 16,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.58)',
  },
  modalScroll: {
    flexGrow: 1,
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: 25,
    borderTopRightRadius: 25,
    paddingHorizontal: 22,
    paddingTop: 12,
    paddingBottom: 28,
  },
  priceModalContent: {
    backgroundColor: Colors.background,
    borderTopLeftRadius: 25,
    borderTopRightRadius: 25,
    paddingHorizontal: 22,
    paddingTop: 12,
    paddingBottom: 28,
  },
  editingServiceName: {
    color: Colors.textSecondary,
    fontSize: 11,
    marginTop: 5,
  },
  modalHandle: {
    width: 38,
    height: 4,
    borderRadius: 3,
    backgroundColor: Colors.border,
    alignSelf: 'center',
    marginBottom: 22,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 20,
  },
  modalEyebrow: {
    color: Colors.secondary,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1.6,
    marginBottom: 5,
  },
  modalTitle: {
    color: Colors.text,
    fontSize: 22,
    fontWeight: '700',
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: Colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inputLabel: {
    color: Colors.textSecondary,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1.1,
    marginBottom: 8,
  },
  input: {
    height: 48,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 11,
    paddingHorizontal: 13,
    color: Colors.text,
    fontSize: 13,
    marginBottom: 8,
  },
  inputError: {
    borderColor: Colors.error,
  },
  errorText: {
    color: Colors.error,
    fontSize: 10,
    marginBottom: 10,
  },
  modalCategories: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    marginBottom: 19,
  },
  modalCategory: {
    maxWidth: '100%',
    paddingHorizontal: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 9,
    paddingVertical: 9,
    backgroundColor: Colors.surface,
  },
  modalCategoryActive: {
    backgroundColor: Colors.primary,
    borderColor: Colors.primary,
  },
  modalCategoryText: {
    color: Colors.textSecondary,
    fontSize: 10,
    fontWeight: '600',
  },
  modalCategoryTextActive: {
    color: Colors.white,
  },
  inputRow: {
    flexDirection: 'row',
    gap: 12,
  },
  inputColumn: {
    flex: 1,
  },
  submitButton: {
    minHeight: 50,
    backgroundColor: Colors.primary,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    marginTop: 4,
  },
  submitButtonDisabled: {
    opacity: 0.6,
  },
  submitButtonText: {
    color: Colors.white,
    fontSize: 13,
    fontWeight: '700',
  },
  cancelButton: {
    alignItems: 'center',
    paddingVertical: 13,
  },
  cancelButtonText: {
    color: Colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
});
