import { ui, touch } from '../../../theme/luxury';
import React, { useMemo } from 'react';
import {
  ActivityIndicator, FlatList, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView,
  StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import Colors from '../../../constants/Colors';
import PinPickerModal from '../../../components/shared/PinPickerModal';
import useStorefrontPreview from '../../../hooks/useStorefrontPreview';
import {
  DAYS, DAY_LABEL, DEFAULT_CITY, MAX_AMENITIES, MAX_GALLERY, SALON_TYPES, STATUS, STEPS,
  TIME_SLOTS, copyDay, pinText, time12,
} from '../../../utils/salonApplication';
import useSalonApplicationForm from '../../../hooks/useSalonApplicationForm';

const COPY = [
  ['Build your brand', 'Tell customers who you are. This is what they will see once you are approved.'],
  ['Where are you located?', 'Customers use your pin and address to find you.'],
  ['Photos and amenities', 'The storefront photo is required and private. Cover, gallery and amenities are optional and public once approved.'],
  ['Review and submit', 'Check everything. An admin reviews it before customers can find your salon.'],
];

export default function SalonApplicationFormScreen() {
  const {
    navigation, app, conflict, conflictFailed, routeId, accountPhone, values, step, setStep,
    errors, banner, ready, loadFailed, mapOpen, setMapOpen, picker, setPicker, ops, amenityText,
    setAmenityText, limit, choice, scroll, spots, account, stillHere, editable, working, load, set,
    checkEarlier, startNew, goBackNow, saveAndExit, next, submit, pickPhotos, sendPhoto,
    confirmRemove, addAmenity, setDay, keepMine, useTheirs, reloadConflict,
  } = useSalonApplicationForm();

  if (loadFailed) {
    return <Shell><Notice text={loadFailed} action="Retry" onAction={load} /><Link text="Back" onPress={goBackNow} /></Shell>;
  }
  if (!ready || (routeId && !app)) return <Shell><ActivityIndicator style={{ marginTop: 80 }} color={Colors.secondary} /></Shell>;
  if (!editable) {
    return <Shell><Notice text="This application is in review and cannot be edited right now." action="Back" onAction={goBackNow} /></Shell>;
  }

  const [title, hint] = COPY[step - 1];
  const spot = key => ({ onLayout: e => { spots.current[key] = e.nativeEvent.layout.y; } });

  return (
    <SafeAreaView style={styles.fill} edges={['top', 'bottom']}>
      <View style={styles.bar}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" style={touch(styles.icon)} disabled={working}
          onPress={() => (step > 1 ? setStep(step - 1) : navigation.goBack())}>
          <Ionicons name="arrow-back" size={24} color={Colors.primary} />
        </Pressable>
        <Text style={styles.barTitle} accessibilityRole="header">Step {step} of {STEPS.length}</Text>
        <Pressable accessibilityRole="button" style={touch(styles.save)} disabled={working} onPress={saveAndExit}>
          <Text style={styles.saveText}>Save & exit</Text>
        </Pressable>
      </View>
      <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: 4, now: step }}>
        {STEPS.map((_, index) => <View key={index} style={[styles.dot, index < step && styles.dotOn]} />)}
      </View>

      <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView ref={scroll} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
          <Text style={styles.heading} accessibilityRole="header">{title}</Text>
          <Text style={styles.hint}>{hint}</Text>

          {app?.status === STATUS.REJECTED && !!app.rejectionReason && (
            <View style={styles.warn} accessibilityRole="alert">
              <Ionicons name="alert-circle-outline" size={20} color={Colors.error} />
              <Text style={styles.warnText}>Rejected: {app.rejectionReason}</Text>
            </View>
          )}
          {!!conflict && (
            <View style={styles.warn} accessibilityRole="alert">
              <Text style={styles.warnText}>This application changed on another device. Choose which version to keep.</Text>
              <Pressable accessibilityRole="button" style={touch(styles.ghost)} onPress={keepMine}><Text style={styles.ghostText}>Keep my edits</Text></Pressable>
              <Pressable accessibilityRole="button" style={touch(styles.ghost)} onPress={useTheirs}><Text style={styles.ghostText}>Use the saved version</Text></Pressable>
            </View>
          )}
          {conflictFailed && (
            <View style={styles.warn} accessibilityRole="alert">
              <Text style={styles.warnText}>This application changed elsewhere and the latest copy could not be loaded.</Text>
              <Pressable accessibilityRole="button" style={touch(styles.ghost)} onPress={reloadConflict}><Text style={styles.ghostText}>Try again</Text></Pressable>
            </View>
          )}
          {!!banner && <View style={styles.warn} accessibilityRole="alert"><Text style={styles.warnText}>{banner}</Text>
            {limit && <Pressable accessibilityRole="button" style={touch(styles.ghost)} onPress={() => navigation.navigate('OwnerApplications')}><Text style={styles.ghostText}>Open My salons</Text></Pressable>}
            {choice && <>
              <Pressable accessibilityRole="button" style={touch(styles.ghost)} onPress={checkEarlier}><Text style={styles.ghostText}>Check my earlier salon</Text></Pressable>
              <Pressable accessibilityRole="button" style={touch(styles.ghost)} onPress={startNew}><Text style={styles.ghostText}>Start this as a new salon</Text></Pressable>
            </>}
          </View>}

          {step === 1 && <>
            <Field label="Salon name" value={values.name} onChangeText={v => set('name', v)} error={errors.name}
              maxLength={100} placeholder="e.g. The Grooming House" {...spot('name')} />
            <Field label="Business phone (optional)" value={values.businessPhone} error={errors.businessPhone}
              onChangeText={v => set('businessPhone', v.replace(/\D/g, '').slice(0, 11))} keyboardType="phone-pad"
              placeholder="03001234567" {...spot('businessPhone')} />
            <Text style={styles.counter}>{values.description.length}/1000 characters in the description</Text>
            <UsePhone phone={accountPhone} current={values.businessPhone} onUse={v => set('businessPhone', v)} />
            <View {...spot('salonType')}>
              <View style={styles.rowBetween}><Text style={styles.label}>Who do you serve? (optional)</Text>
                {!!values.salonType && <Pressable accessibilityRole="button" accessibilityLabel="Clear who you serve" hitSlop={10} onPress={() => set('salonType', '')}><Text style={styles.link}>Clear</Text></Pressable>}</View>
              <View style={styles.row}>
                {SALON_TYPES.map(type => {
                  const on = values.salonType === type.value;
                  return (
                    <Pressable key={type.value} accessibilityRole="radio" accessibilityState={{ selected: on }}
                      onPress={() => set('salonType', type.value)} style={touch([styles.choice, on && styles.choiceOn])}>
                      <Ionicons name={type.icon} size={22} color={on ? Colors.textLight : Colors.primary} />
                      <Text style={[styles.choiceText, on && { color: Colors.textLight }]}>{type.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
              {!!errors.salonType && <Text style={styles.error}>{errors.salonType}</Text>}
            </View>
            <Field label="Description (optional)" value={values.description} onChangeText={v => set('description', v)}
              multiline maxLength={1000} error={errors.description} placeholder="A line or two about your salon" {...spot('description')} />
          </>}

          {step === 2 && <>
            <Field label="City" value={values.city} onChangeText={v => set('city', v)} error={errors.city} maxLength={100} {...spot('city')} />
            {!values.city.trim() && <Pressable accessibilityRole="button" onPress={() => set('city', DEFAULT_CITY)}><Text style={styles.link}>Use {DEFAULT_CITY}</Text></Pressable>}
            <Field label="Area" value={values.area} onChangeText={v => set('area', v)} error={errors.area} maxLength={100}
              placeholder="e.g. DHA Phase 6" {...spot('area')} />
            <Field label="Full street address" value={values.address} onChangeText={v => set('address', v)} error={errors.address}
              placeholder="Shop, building, street" maxLength={300} multiline {...spot('address')} />
            <View {...spot('location')}>
              <Text style={styles.label}>Map pin</Text>
              <Pressable accessibilityRole="button" style={touch([styles.pin, errors.location && styles.pinError])} onPress={() => setMapOpen(true)}>
                <Ionicons name={values.location ? 'location' : 'location-outline'} size={22} color={Colors.secondary} />
                <Text style={styles.pinText}>{values.location ? `Pin set · ${pinText(values.location)}` : 'Drop a pin on the map'}</Text>
                <Text style={styles.link}>{values.location ? 'Change' : 'Open map'}</Text>
              </Pressable>
              {!!errors.location && <Text style={styles.error}>{errors.location}</Text>}
            </View>
            <View {...spot('hours')}>
              <Text style={styles.label}>Opening hours (optional)</Text>
              {DAYS.map(day => {
                const entry = values.hours[day];
                return (
                  <View key={day} style={styles.day}>
                    <Text style={styles.dayName}>{DAY_LABEL[day]}</Text>
                    <View style={styles.dayCol}>
                      <View style={styles.row}>
                        <Seg label="Open" on={entry && !entry.isClosed} onPress={() => setDay(day, { isClosed: false })} />
                        <Seg label="Closed" on={!!entry?.isClosed} onPress={() => setDay(day, { isClosed: true })} />
                      </View>
                      {entry && !entry.isClosed && (
                        <View style={styles.row}>
                          <Pressable accessibilityRole="button" accessibilityLabel={`${DAY_LABEL[day]} opens at ${time12(entry.openTime)}`}
                            style={touch(styles.time)} onPress={() => setPicker({ day, which: 'openTime' })}>
                            <Text style={styles.timeText}>{time12(entry.openTime)}</Text>
                          </Pressable>
                          <Text style={styles.hint}>to</Text>
                          <Pressable accessibilityRole="button" accessibilityLabel={`${DAY_LABEL[day]} closes at ${time12(entry.closeTime)}`}
                            style={touch(styles.time)} onPress={() => setPicker({ day, which: 'closeTime' })}>
                            <Text style={styles.timeText}>{time12(entry.closeTime)}</Text>
                          </Pressable>
                        </View>
                      )}
                      {entry && !entry.isClosed && entry.openTime && entry.closeTime && (
                        <Pressable accessibilityRole="button" onPress={() => set('hours', copyDay(values.hours, day, DAYS.filter(d => d !== day)))}>
                          <Text style={styles.link}>Copy to all other days</Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                );
              })}
              {Object.keys(values.hours).length > 0 && <Pressable accessibilityRole="button" onPress={() => set('hours', {})}><Text style={styles.link}>Clear all opening hours</Text></Pressable>}
              {!!errors.hours && <Text style={styles.error}>{errors.hours}</Text>}
            </View>
          </>}

          {step === 3 && <>
            <View {...spot('photo')}>
              <Text style={styles.label}>Storefront photo (required, private)</Text>
              <View style={styles.privacy}>
                <Ionicons name="lock-closed-outline" size={18} color={Colors.secondary} />
                <Text style={styles.privacyText}>Private verification photo. Show your entrance and business name. Only you and the reviewing admin can see it; it is never your public cover.</Text>
              </View>
              <View style={[styles.photo, errors.photo && styles.pinError]}>
                {app?.storefrontAssetId
                  ? <PrivatePhoto applicationId={app.id} assetId={app.storefrontAssetId} account={account} stillHere={stillHere} />
                  : <Ionicons name="camera-outline" size={40} color={Colors.textMuted} />}
                {ops.STOREFRONT?.state === 'uploading' && <View style={styles.scrim}><ActivityIndicator color={Colors.white} /><Text style={styles.scrimText}>Uploading…</Text></View>}
              </View>
              <Text style={styles.status} accessibilityLiveRegion="polite">
                {ops.STOREFRONT?.state === 'uploading' ? 'Uploading your photo…' : app?.hasStorefront ? 'Storefront photo saved.' : 'No storefront photo yet.'}
              </Text>
              <PhotoOp op={ops.STOREFRONT} onRetry={() => ops.STOREFRONT?.asset && sendPhoto(ops.STOREFRONT.asset, 'STOREFRONT')} busy={working} />
              {!!errors.photo && <Text style={styles.error}>{errors.photo}</Text>}
              <View style={styles.row}>
                <Pressable accessibilityRole="button" disabled={working} style={touch([styles.ghost, styles.grow])} onPress={() => pickPhotos('STOREFRONT', 'camera')}>
                  <Ionicons name="camera-outline" size={18} color={Colors.primary} /><Text style={styles.ghostText}>{app?.hasStorefront ? 'Replace: camera' : 'Camera'}</Text>
                </Pressable>
                <Pressable accessibilityRole="button" disabled={working} style={touch([styles.ghost, styles.grow])} onPress={() => pickPhotos('STOREFRONT', 'library')}>
                  <Ionicons name="images-outline" size={18} color={Colors.primary} /><Text style={styles.ghostText}>{app?.hasStorefront ? 'Replace: gallery' : 'Gallery'}</Text>
                </Pressable>
              </View>
              {!!app?.hasStorefront && <Pressable accessibilityRole="button" disabled={working} style={touch(styles.ghost)}
                onPress={() => confirmRemove(app.storefrontAssetId, 'storefront photo', 'You will not be able to submit until you add a new storefront photo.')}>
                <Text style={styles.dangerText}>Remove storefront photo</Text></Pressable>}
              <Text style={styles.hint}>JPEG, PNG or WebP, up to 5 MB. A replacement keeps the saved photo until the new one is confirmed.</Text>
            </View>

            <View>
              <Text style={styles.label}>Cover photo (optional, public after approval)</Text>
              {app?.photos?.cover ? <PublicPhoto url={app.photos.cover.url} label="Cover photo" /> : <Text style={styles.hint}>No cover photo yet.</Text>}
              <PhotoOp op={ops.COVER} onRetry={() => ops.COVER?.asset && sendPhoto(ops.COVER.asset, 'COVER')} busy={working} />
              <View style={styles.row}>
                <Pressable accessibilityRole="button" disabled={working} style={touch([styles.ghost, styles.grow])} onPress={() => pickPhotos('COVER', 'library')}>
                  <Text style={styles.ghostText}>{app?.photos?.cover ? 'Replace cover' : 'Add cover'}</Text></Pressable>
                {!!app?.photos?.cover && <Pressable accessibilityRole="button" disabled={working} style={touch([styles.ghost, styles.grow])}
                  onPress={() => confirmRemove(app.photos.cover.assetId, 'cover photo')}><Text style={styles.dangerText}>Remove</Text></Pressable>}
              </View>
            </View>

            <View>
              <Text style={styles.label}>Gallery (optional, up to {MAX_GALLERY}, public after approval)</Text>
              <View style={styles.grid}>
                {(app?.photos?.gallery || []).map((item, index) => (
                  <View key={item.assetId} style={styles.thumb}>
                    <PublicPhoto url={item.url} label={`Gallery photo ${index + 1}`} small />
                    <Pressable accessibilityRole="button" accessibilityLabel={`Remove gallery photo ${index + 1}`} disabled={working} hitSlop={6}
                      style={touch(styles.thumbX)} onPress={() => confirmRemove(item.assetId, 'gallery photo')}>
                      <Ionicons name="close" size={16} color={Colors.white} /></Pressable>
                  </View>
                ))}
              </View>
              <PhotoOp op={ops.GALLERY} onRetry={() => ops.GALLERY?.asset && sendPhoto(ops.GALLERY.asset, 'GALLERY')} busy={working} />
              <Pressable accessibilityRole="button" disabled={working || (app?.photos?.gallery?.length || 0) >= MAX_GALLERY} style={touch([styles.ghost, ((app?.photos?.gallery?.length || 0) >= MAX_GALLERY) && { opacity: 0.5 }])}
                onPress={() => pickPhotos('GALLERY', 'library')}>
                <Ionicons name="add" size={18} color={Colors.primary} /><Text style={styles.ghostText}>{(app?.photos?.gallery?.length || 0) >= MAX_GALLERY ? 'Gallery is full' : 'Add to gallery'}</Text>
              </Pressable>
            </View>

            <View {...spot('amenities')}>
              <Text style={styles.label}>Amenities (optional, up to {MAX_AMENITIES})</Text>
              <View style={styles.row}>
                {values.amenities.map(item => (
                  <Pressable key={item} accessibilityRole="button" accessibilityLabel={`Remove ${item}`} style={touch(styles.chip)}
                    onPress={() => set('amenities', values.amenities.filter(x => x !== item))}>
                    <Text style={styles.chipText}>{item}</Text><Ionicons name="close" size={14} color={Colors.primary} /></Pressable>
                ))}
              </View>
              <View style={styles.row}>
                <TextInput value={amenityText} onChangeText={setAmenityText} maxLength={40} placeholder="e.g. Air conditioning" accessibilityLabel="New amenity"
                  placeholderTextColor={Colors.textMuted} style={[styles.input, styles.grow]} onSubmitEditing={addAmenity} />
                <Pressable accessibilityRole="button" style={touch(styles.ghost)} onPress={addAmenity}><Text style={styles.ghostText}>Add</Text></Pressable>
              </View>
              {!!errors.amenities && <Text style={styles.error}>{errors.amenities}</Text>}
            </View>
          </>}

          {step === 4 && <>
            <Summary title="Brand" onEdit={() => setStep(1)} rows={[
              ['Name', values.name], ['Phone', values.businessPhone || 'Not added'],
              ['Type', SALON_TYPES.find(t => t.value === values.salonType)?.label || '—'],
              ['About', values.description || 'Not added']]} />
            <Summary title="Location" onEdit={() => setStep(2)} rows={[
              ['Address', [values.address, values.area, values.city].filter(Boolean).join(', ')],
              ['Pin', values.location ? pinText(values.location) : 'Not set'],
              ...DAYS.map(day => [DAY_LABEL[day], !values.hours[day] ? 'Not set' : values.hours[day].isClosed ? 'Closed'
                : `${time12(values.hours[day].openTime)} – ${time12(values.hours[day].closeTime)}`])]} />
            <Summary title="Photos and amenities" onEdit={() => setStep(3)} rows={[
              ['Storefront (private)', app?.hasStorefront ? 'Saved' : 'Missing: add one to submit'],
              ['Cover (public)', app?.photos?.cover ? 'Added' : 'Not added'],
              ['Gallery (public)', `${app?.photos?.gallery?.length || 0} of ${MAX_GALLERY}`],
              ['Amenities', values.amenities.length ? values.amenities.join(', ') : 'None']]} />
            <Summary title="Verification" onEdit={() => setStep(4)} rows={[
              ['CNIC', app?.cnicMasked ? `On file · ${app.cnicMasked}`
                : app?.cnicKnown ? 'Not on your account. Contact support to correct it; it cannot be added here.' : 'Checked when you submit']]} />
            <Text style={styles.hint}>An admin reviews your application manually before customers can find your salon. We cannot promise how long it takes.</Text>
            {Object.keys(errors).some(k => errors[k]) && <Text style={styles.error}>Fix the highlighted details first.</Text>}
          </>}
        </ScrollView>

        <View style={styles.footer}>
          <Pressable accessibilityRole="button" disabled={working || (step === 4 && !app?.hasStorefront)} onPress={step === 4 ? submit : next}
            style={touch([styles.primary, (working || (step === 4 && !app?.hasStorefront)) && { opacity: 0.6 }])}>
            {working ? <ActivityIndicator color={Colors.textLight} />
              : <Text style={styles.primaryText}>{step === 4 ? (app?.status === STATUS.REJECTED ? 'Resubmit for review' : 'Submit application') : 'Continue'}</Text>}
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      <PinPickerModal visible={mapOpen} initial={values.location} onClose={() => setMapOpen(false)}
        onConfirm={point => { set('location', point); setMapOpen(false); }} />
      <TimeModal picker={picker} values={values} onClose={() => setPicker(null)}
        onPick={time => { setDay(picker.day, { [picker.which]: time }); setPicker(null); }} />
    </SafeAreaView>
  );
}

// ---- small pieces ----
// The private storefront, fetched through the authenticated content route and held only in memory.
function PrivatePhoto({ applicationId, assetId, account, stillHere }) {
  const state = useStorefrontPreview({ applicationId, assetId, account, stillHere });
  if (state.loading) return <ActivityIndicator color={Colors.secondary} />;
  if (state.failed) {
    return <View style={styles.center}><Text style={styles.hint}>The preview is unavailable. Your photo is still saved.</Text>
      <Pressable accessibilityRole="button" style={touch(styles.ghost)} onPress={state.retry}><Text style={styles.ghostText}>Retry preview</Text></Pressable></View>;
  }
  return <Image source={{ uri: state.uri }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityLabel="Your private storefront photo" />;
}
function PublicPhoto({ url, label, small }) {
  return url ? <Image source={{ uri: url }} accessibilityLabel={label} style={small ? styles.thumbImg : styles.coverImg} />
    : <View style={[small ? styles.thumbImg : styles.coverImg, styles.center]}><Ionicons name="image-outline" size={24} color={Colors.textMuted} /></View>;
}
function PhotoOp({ op, onRetry, busy }) {
  if (!op) return null;
  if (op.state === 'uploading') return <Text style={styles.status} accessibilityLiveRegion="polite">Uploading…</Text>;
  return <View accessibilityRole="alert" style={{ gap: 6 }}><Text style={styles.error}>{op.message}</Text>
    {!!op.asset && <Pressable accessibilityRole="button" disabled={busy} style={touch(styles.ghost)} onPress={onRetry}><Text style={styles.ghostText}>Retry this photo</Text></Pressable>}</View>;
}
function Shell({ children }) { return <SafeAreaView style={styles.fill}><View style={styles.body}>{children}</View></SafeAreaView>; }
function Link({ text, onPress }) { return <Pressable accessibilityRole="button" style={touch(styles.ghost)} onPress={onPress}><Text style={styles.ghostText}>{text}</Text></Pressable>; }
function Notice({ text, action, onAction }) {
  return <View style={styles.warn} accessibilityRole="alert"><Text style={styles.warnText}>{text}</Text><Link text={action} onPress={onAction} /></View>;
}
function Seg({ label, on, onPress }) {
  return <Pressable accessibilityRole="radio" accessibilityState={{ selected: !!on }} onPress={onPress} style={touch([styles.seg, on && styles.segOn])}>
    <Text style={[styles.segText, on && { color: Colors.textLight }]}>{label}</Text></Pressable>;
}
function Field({ label, error, multiline, ...props }) {
  return (
    <View onLayout={props.onLayout}>
      <Text style={styles.label}>{label}</Text>
      <TextInput {...props} multiline={multiline} accessibilityLabel={label} placeholderTextColor={Colors.textMuted}
        style={[styles.input, multiline && { minHeight: 88, textAlignVertical: 'top' }, !!error && styles.inputError]} />
      {!!error && <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}
    </View>
  );
}
function UsePhone({ phone, current, onUse }) {
  const digits = String(phone || '').replace(/\D/g, '');
  const local = digits.startsWith('92') ? '0' + digits.slice(2) : digits;
  if (!/^0\d{10}$/.test(local) || local === current) return null;
  return <Pressable accessibilityRole="button" onPress={() => onUse(local)}><Text style={styles.link}>Use my verified number ({local})</Text></Pressable>;
}
function Summary({ title, rows, onEdit }) {
  return (
    <View style={styles.card}>
      <View style={styles.cardHead}><Text style={styles.label}>{title}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${title}`} hitSlop={10} onPress={onEdit}><Text style={styles.link}>Edit</Text></Pressable></View>
      {rows.map(([key, value]) => <View key={key} style={styles.sum}><Text style={styles.sumKey}>{key}</Text><Text style={styles.sumValue}>{value || '—'}</Text></View>)}
    </View>
  );
}
function TimeModal({ picker, values, onClose, onPick }) {
  const current = picker ? values.hours[picker.day]?.[picker.which] : '';
  const slots = useMemo(() => (current && !TIME_SLOTS.includes(current) ? [current, ...TIME_SLOTS] : TIME_SLOTS), [current]);
  return (
    <Modal visible={!!picker} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={touch(styles.sheetBack)} onPress={onClose} accessibilityLabel="Close time picker" />
      <View style={styles.sheet}>
        <Text style={styles.label}>{picker ? `${DAY_LABEL[picker.day]} ${picker.which === 'openTime' ? 'opens' : 'closes'}` : ''}</Text>
        <FlatList data={slots} keyExtractor={item => item} initialNumToRender={20}
          renderItem={({ item }) => (
            <Pressable accessibilityRole="button" style={touch([styles.slot, item === current && styles.slotOn])} onPress={() => onPick(item)}>
              <Text style={[styles.slotText, item === current && { color: Colors.textLight }]}>{time12(item)}</Text>
            </Pressable>
          )} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, ...ui.canvas },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
  icon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  barTitle: { fontSize: 14, fontWeight: '600', color: Colors.textSecondary },
  save: { minHeight: 48, paddingHorizontal: 12, justifyContent: 'center' },
  saveText: { color: Colors.secondary, fontWeight: '700' },
  track: { flexDirection: 'row', gap: 6, paddingHorizontal: 20, paddingBottom: 6 },
  dot: { flex: 1, height: 4, borderRadius: 2, backgroundColor: Colors.border },
  dotOn: { backgroundColor: Colors.secondary },
  body: { padding: 20, paddingBottom: 32, gap: 16 },
  heading: { fontSize: 26, fontWeight: '800', color: Colors.primary },
  hint: { color: Colors.textSecondary, lineHeight: 21 },
  label: { fontSize: 15, fontWeight: '600', color: Colors.primary, marginBottom: 6 },
  input: { paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: Colors.text, ...ui.field },
  inputError: { borderColor: Colors.error },
  error: { color: Colors.error, marginTop: 6, lineHeight: 19 },
  row: { flexDirection: 'row', gap: 10, alignItems: 'center', flexWrap: 'wrap' },
  grow: { flex: 1 },
  choice: { flex: 1, minHeight: 76, borderRadius: 14, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface,
    alignItems: 'center', justifyContent: 'center', gap: 4 },
  choiceOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  choiceText: { fontWeight: '600', color: Colors.primary },
  link: { color: Colors.secondary, fontWeight: '700', paddingVertical: 8 },
  pin: { minHeight: 56, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface,
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14 },
  pinError: { borderColor: Colors.error },
  pinText: { flex: 1, color: Colors.text },
  day: { flexDirection: 'row', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderColor: Colors.border },
  dayName: { width: 40, fontWeight: '700', color: Colors.primary, paddingTop: 12 },
  dayCol: { flex: 1, gap: 8 },
  seg: { minHeight: 44, minWidth: 84, borderRadius: 10, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  segOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  segText: { fontWeight: '600', color: Colors.primary },
  time: { minWidth: 96, alignItems: 'center', justifyContent: 'center', ...ui.field },
  timeText: { color: Colors.text, fontWeight: '600' },
  privacy: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: 12, backgroundColor: Colors.surfaceSecondary, marginBottom: 12 },
  privacyText: { flex: 1, color: Colors.text, lineHeight: 20 },
  photo: { height: 200, borderRadius: 16, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden', marginBottom: 10 },
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(23,21,19,0.6)', alignItems: 'center', justifyContent: 'center', gap: 8 },
  scrimText: { color: Colors.white, fontWeight: '600' },
  status: { color: Colors.textSecondary, marginBottom: 10 },
  ghost: {
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    paddingHorizontal: 16,
    marginTop: 6,
    borderRadius: ui.radius.pill,
    minHeight: ui.minTouchSize,
    justifyContent: "center",
  },
  ghostText: { color: Colors.primary, fontWeight: '600' },
  warn: { padding: 14, borderRadius: 12, backgroundColor: '#FBEAE8', borderWidth: 1, borderColor: Colors.error, gap: 8, flexDirection: 'column' },
  warnText: { color: Colors.text, lineHeight: 20 },
  card: { padding: 16, borderWidth: 1, borderColor: Colors.border, gap: 6, ...ui.card },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sum: { flexDirection: 'row', gap: 12 },
  sumKey: { width: 104, color: Colors.textSecondary },
  sumValue: { flex: 1, color: Colors.text },
  footer: { padding: 16, paddingTop: 8, borderTopWidth: 1, borderColor: Colors.border, ...ui.canvas },
  primary: { ...ui.action },
  primaryText: { color: Colors.textLight, fontSize: 16, fontWeight: '700' },
  sheetBack: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: { maxHeight: '55%', padding: 16, ...ui.sheet },
  slot: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 10 },
  slotOn: { backgroundColor: Colors.primary },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  counter: { color: Colors.textSecondary, fontSize: 12 },
  center: { alignItems: 'center', justifyContent: 'center', gap: 8, padding: 12 },
  dangerText: { color: Colors.error, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 8 },
  thumb: { width: 96, height: 96 },
  thumbImg: { width: 96, height: 96, borderRadius: 12, backgroundColor: Colors.surfaceSecondary },
  thumbX: { position: 'absolute', top: -6, right: -6, width: 28, height: 28, borderRadius: 14, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  coverImg: { height: 140, borderRadius: 14, backgroundColor: Colors.surfaceSecondary, marginBottom: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 12, borderRadius: 18, backgroundColor: Colors.surfaceSecondary },
  chipText: { color: Colors.primary, fontWeight: '600' },
  slotText: { fontSize: 16, color: Colors.text },
});
