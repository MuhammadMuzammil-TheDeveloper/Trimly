import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, BackHandler } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useNavigation, useRoute } from '@react-navigation/native';

import useAuthStore from '../store/useAuthStore';
import { accountOf } from '../utils/bookingUtils';
import { requestId } from '../utils/requestId';
import useSalonApplicationStore from '../store/useSalonApplicationStore';
import {
  applicationMessage, classify, fieldErrorsOf, labelOfMissing, missingOf,
} from '../services/salonApplicationService';
import {
  MAX_GALLERY, STATUS, accountStillHere, amenityProblem, blockedKeys, changedKeys, emptyValues,
  fieldsOfStep, firstIncompleteStep, chooseVersion, persistForm, reconcileRecovery, photoProblem,
  stepOfError, stepOfMissing, validate, valuesFromApplication,
} from '../utils/salonApplication';
import { toast } from '../utils/toast';

export default function useSalonApplicationForm() {
  const navigation = useNavigation();
  const route = useRoute();
  const store = useSalonApplicationStore();
  const { current: app, busy, conflict, conflictFailed } = store;
  const routeId = route.params?.applicationId || '';
  const accountPhone = useAuthStore(state => state.user?.phone) || '';

  const [values, setValues] = useState(emptyValues);
  const [saved, setSaved] = useState(emptyValues);
  const [step, setStep] = useState(1);
  const [errors, setErrors] = useState({});
  const [banner, setBanner] = useState('');
  const [ready, setReady] = useState(!routeId);
  const [loadFailed, setLoadFailed] = useState('');
  const [mapOpen, setMapOpen] = useState(false);
  const [picker, setPicker] = useState(null); // { day, which }
  const [ops, setOps] = useState({});          // per purpose: { asset, state: 'uploading' | 'failed', message }
  const [amenityText, setAmenityText] = useState('');
  const [recon, setRecon] = useState(null);      // { merged, conflicts } after a recovered create disagreed with this form
  const [limit, setLimit] = useState(false);      // the server refused a new application: too many unfinished
  const [choice, setChoice] = useState(false);    // an earlier new salon is unresolved: recover it or start new
  const attempt = useRef({ formId: requestId(), original: null, discardId: null });
  // The one application this form owns: its route id, or its own confirmed create. Never read from the global store.
  const formApp = useRef(routeId);
  const loadMark = useRef(0);
  const submitting = useRef(false);
  const scroll = useRef(null);
  const spots = useRef({});
  const leaving = useRef(false);
  const initialised = useRef('');
  const mounted = useRef(true);
  const account = useAuthStore(accountOf);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  // A result that arrives after the owner left, or on another account, changes nothing here.
  const stillHere = accountStillHere(useAuthStore.getState, mounted);

  const dirty = changedKeys(values, saved).length > 0;
  const editable = !app || app.status === STATUS.DRAFT || app.status === STATUS.REJECTED;
  const working = !!busy;

  // ---- load and resume ----
  const load = useCallback(async () => {
    setLoadFailed('');
    const mark = ++loadMark.current;
    const at = useAuthStore.getState() && accountOf(useAuthStore.getState());
    try {
      const loaded = await useSalonApplicationStore.getState().open(routeId);
      if (mark !== loadMark.current || !mounted.current || accountOf(useAuthStore.getState()) !== at) return;   // superseded
      const initial = valuesFromApplication(loaded);
      initialised.current = loaded.id;
      formApp.current = loaded.id;
      setValues(initial); setSaved(initial);
      setStep(firstIncompleteStep(initial, loaded.hasStorefront));
      setReady(true);
    } catch (error) {
      if (error?.stale || mark !== loadMark.current || !mounted.current) return;
      setLoadFailed(applicationMessage(error, 'The application could not be loaded.'));
    }
  }, [routeId]);
  useEffect(() => {
    if (routeId) load(); else useSalonApplicationStore.getState().close();
    return () => { loadMark.current += 1; useSalonApplicationStore.getState().close(); };
  }, [routeId, load]);

  const set = (key, value) => {
    setValues(previous => ({ ...previous, [key]: value }));
    setErrors(previous => (previous[key] ? { ...previous, [key]: undefined } : previous));
  };

  // ---- saving ----
  const refreshSaved = () => {
    const now = useSalonApplicationStore.getState().current;
    if (now) setSaved(valuesFromApplication(now));
  };
  const reloadServerCopy = async () => {
    const id = formApp.current;
    if (id) { try { await useSalonApplicationStore.getState().open(id); refreshSaved(); } catch { /* shown by the store */ } }
  };
  // Shows what the server said and returns its kind. Missing items open the step that fixes them.
  const report = error => {
    const kind = classify(error);
    const named = fieldErrorsOf(error);
    if (Object.keys(named).length) setErrors(previous => ({ ...previous, ...named }));
    const missing = missingOf(error).length ? missingOf(error) : error?.missingFields || [];
    if (missing.length) {
      const target = stepOfMissing(missing);
      if (target && target !== step) setStep(target);
      setBanner('Still needed: ' + missing.map(labelOfMissing).join(', ') + '.' + (missing.includes('ownerCnic')
        ? ' The CNIC on your account needs correcting. Contact support; you cannot add it here.' : ''));
      return kind;
    }
    if (kind === 'STALE') return kind;                   // the store has loaded the newer copy
    setBanner(applicationMessage(error));
    if (kind === 'LOCKED' || kind === 'INVALID_STATE') reloadServerCopy();   // show the real state
    return kind;
  };

  // Saves what changed since the server-confirmed copy. True when the server holds the values.
  // Clears use the documented values (null, '' or []); a required field is never sent blank.
  // A create whose reply was lost is recovered with its original body and key (see persistForm);
  // fields this form never touched keep the server's value and are never sent as clears.
  const persist = async () => {
    const store = useSalonApplicationStore.getState();
    if (store.conflict) { setBanner('Choose which version to keep before saving.'); return false; }
    let snapshot = values;
    const blocked = blockedKeys(snapshot, saved);
    if (blocked.length) {
      const restore = Object.fromEntries(blocked.map(key => [key, saved[key]]));
      snapshot = { ...snapshot, ...restore };
      setValues(previous => ({ ...previous, ...restore }));
      setBanner('These cannot be left blank, so the saved value was kept: ' + blocked.join(', ') + '.');
    } else setBanner('');
    const at = account;
    try {
      const result = await persistForm({ store: useSalonApplicationStore, snapshot, saved, attempt: attempt.current,
        expectId: formApp.current, live: () => stillHere(at),
        onDraftReady: (id, baseline, edits) => {
          formApp.current = id;
          setSaved(baseline);
          setValues(edits);
        },
      });
      if (!stillHere(at) || result.aborted) return false;
      setChoice(false); setLimit(false);
      if (result.created && result.app?.id) formApp.current = result.app.id;
      if (result.created || result.app) { setSaved(result.saved); if (result.values !== snapshot) setValues(result.values); }
      if (result.locked) {
        leaving.current = true;
        useSalonApplicationStore.getState().load();
        navigation.replace('OwnerApplications', { recovered: result.app?.status || '' });
        return false;
      }
      if (result.conflicted) {   // nothing was saved: values and baseline are already merged with the newer server copy
        setRecon({ merged: result.values, conflicts: result.conflicts });
        setBanner(result.conflicts.length
          ? 'This salon changed elsewhere. Choose which version to keep for: ' + result.conflicts.join(', ') + '.'
          : 'This salon changed elsewhere. Your edits were kept on top of the newer version. Choose how to continue.');
        return false;
      }
      return true;
    } catch (error) {
      if (!stillHere(at) || error?.stale) return false;
      const kind = classify(error);
      if (error?.recoveryRequired) { setChoice(true); setBanner(error.message); }
      else if (error?.unconfirmed) setBanner('We could not confirm the save. Your edits are kept here. Tap Continue to check again; the same request is replayed, so no duplicate is made.');
      else if (kind === 'TOO_MANY') {
        setLimit(true);
        setBanner('You already have the maximum of 10 unfinished applications. Your entries here are kept. Open My salons to continue a draft or correct a rejected application.');
        useSalonApplicationStore.getState().load();
      } else report(error);
      return false;
    }
  };

  // The owner picked "check my earlier salon": replay its original request only. This form stays as it is.
  const checkEarlier = async () => {
    const at = account;
    try {
      const earlier = await useSalonApplicationStore.getState().recover({});
      if (!stillHere(at)) return;
      setChoice(false);
      useSalonApplicationStore.getState().load();
      setBanner(earlier ? `Your earlier salon was found (${earlier.name || 'untitled'}, ${earlier.status.toLowerCase()}). It is listed in My salons. Tap Continue to create this new one.` : '');
    } catch (error) {
      if (stillHere(at) && !error?.stale) setBanner(error?.unconfirmed ? 'The earlier salon still could not be confirmed. Try again.' : applicationMessage(error));
    }
  };
  const startNew = () => Alert.alert('Start a new salon?', 'If the earlier salon was actually saved, this could create a second one. You can check it first.', [
    { text: 'Check it first', style: 'cancel', onPress: checkEarlier },
    { text: 'Start new', style: 'destructive', onPress: () => { attempt.current.discardId = useSalonApplicationStore.getState().recovery?.id || null; setChoice(false); setBanner('Tap Continue to start this as a new salon.'); } },
  ]);

  const goBackNow = () => { leaving.current = true; navigation.goBack(); };

  const saveAndExit = async () => {
    if (!app && !dirty) return goBackNow();
    if (await persist()) { toast.success('Changes saved successfully.'); goBackNow(); }
    else Alert.alert('Not saved', 'Your changes could not be saved. Stay here and retry, or leave without saving.', [
      { text: 'Stay', style: 'cancel' }, { text: 'Leave', style: 'destructive', onPress: goBackNow },
    ]);
  };

  // Leaving with unsaved edits always asks first.
  useEffect(() => navigation.addListener('beforeRemove', event => {
    if (leaving.current || !dirty || !editable) return;
    event.preventDefault();
    Alert.alert('Discard changes?', 'You have edits that are not saved.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => { leaving.current = true; navigation.dispatch(event.data.action); } },
    ]);
  }), [navigation, dirty, editable]);

  useEffect(() => {
    const handler = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step > 1 && !working) { setStep(step - 1); return true; }
      return false;
    });
    return () => handler.remove();
  }, [step, working]);

  // ---- steps ----
  const stepErrors = number => {
    const all = validate(values, { hasPhoto: !!app?.hasStorefront });
    const mine = {};
    fieldsOfStep(number).forEach(field => { if (all[field]) mine[field] = all[field]; });
    return mine;
  };
  const showErrors = found => {
    setErrors(found);
    const first = ['name', 'businessPhone', 'salonType', 'description', 'city', 'area', 'address', 'location', 'hours', 'photo', 'amenities']
      .find(field => found[field]);
    if (first && spots.current[first] != null) scroll.current?.scrollTo({ y: Math.max(0, spots.current[first] - 12), animated: true });
  };

  const next = async () => {
    if (working) return;
    const found = stepErrors(step);
    if (Object.keys(found).length) return showErrors(found);
    setErrors({});
    if (!(await persist())) return;
    setStep(step + 1);
    scroll.current?.scrollTo({ y: 0, animated: false });
  };

  const submit = async () => {
    if (working) return;
    const found = validate(values, { hasPhoto: !!app?.hasStorefront });
    if (Object.keys(found).length) {
      const target = stepOfError(found);
      setStep(target); return showErrors(found);
    }
    if (submitting.current) return;
    const at = account;
    const appId = formApp.current;
    if (!(await persist())) return;
    const target = formApp.current;
    if (!stillHere(at) || !target || (appId && appId !== target)) return;
    submitting.current = true;
    try {
      await useSalonApplicationStore.getState().submit(target);
      if (!stillHere(at)) return;
      leaving.current = true;
      useSalonApplicationStore.getState().load();
      toast.success('Your salon has been sent for review.');
      navigation.replace('OwnerApplications', { submitted: true });
    } catch (error) {
      if (!stillHere(at) || error?.stale) return;
      if (error?.denied && !error.missingFields?.length) setBanner(error.message);
      else if (error?.unconfirmed) setBanner('We could not confirm the submission. Open My salons and refresh before trying again.');
      else report(error);
    } finally { submitting.current = false; }
  };

  // ---- photos: one file per request, in order ----
  const setOp = (key, value) => setOps(previous => ({ ...previous, [key]: value }));
  const sameApp = (at, appId) => stillHere(at) && (!appId || (formApp.current === appId && useSalonApplicationStore.getState().current?.id === appId));
  const pickPhotos = async (purpose, source) => {
    if (working || !editable) return;
    const at = account;
    const appId = formApp.current;
    try {
      const permission = source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setOp(purpose, { state: 'failed', message: `Allow ${source === 'camera' ? 'camera' : 'photo'} access in Settings, or choose the other option.` });
        return;
      }
      const room = purpose === 'GALLERY' ? Math.max(1, MAX_GALLERY - (app?.photos?.gallery?.length || 0)) : 1;
      const options = { mediaTypes: ['images'], allowsEditing: false, quality: 0.8,
        ...(purpose === 'GALLERY' && source !== 'camera' ? { allowsMultipleSelection: true, selectionLimit: room } : {}) };
      const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled || !result.assets?.length) return;
      if (!sameApp(at, appId)) return;     // the owner or form changed while the picker was open
      const assets = result.assets.slice(0, room);
      for (let index = 0; index < assets.length; index += 1) {
        if (!sameApp(at, appId)) return;   // checked again before every file
        const ok = await sendPhoto(assets[index], purpose, at, appId);
        if (!ok) {
          const left = assets.length - index - 1;
          if (left > 0) setOps(previous => ({ ...previous, [purpose]: { ...previous[purpose], message: (previous[purpose]?.message || '') + ` ${left} more not uploaded.` } }));
          break;
        }
      }
    } catch {
      setOp(purpose, { state: 'failed', message: 'The photo could not be opened. Try again.' });
    }
  };
  // True when the server confirmed this file. A failure keeps everything already saved.
  const sendPhoto = async (asset, purpose, at = account, appId = formApp.current) => {
    const problem = photoProblem(asset);
    if (problem) { setOp(purpose, { asset: undefined, state: 'failed', message: problem }); return false; }
    if (!sameApp(at, appId)) return false;    // before anything is written
    if (!(await persist())) return false;     // details must be saved first so the revision is current
    const target = formApp.current;
    if (!stillHere(at) || !target || (appId && appId !== target)) return false;
    setOp(purpose, { asset, state: 'uploading', message: '' });
    try {
      await useSalonApplicationStore.getState().upload(asset, purpose, target);
      if (!stillHere(at)) return false;
      setErrors(previous => ({ ...previous, photo: undefined }));
      setOp(purpose, null);
      refreshSaved();
      return true;
    } catch (error) {
      if (!stillHere(at) || error?.stale) return false;
      const kind = classify(error);
      setOp(purpose, { asset, state: 'failed', message: error?.denied ? error.message
        : error?.unconfirmed ? 'We could not confirm that upload. The saved photos shown are what the server holds; try again if yours is missing.'
          : kind === 'STALE' ? 'The application changed elsewhere. Reload it below, then add the photo again.' : applicationMessage(error, 'Upload failed.') });
      return false;
    }
  };
  const confirmRemove = (assetId, label, extra = '') => {
    const at = account;
    const appId = formApp.current;
    Alert.alert('Remove ' + label + '?', extra || 'This cannot be undone.', [
    { text: 'Keep it', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: async () => {
      if (!appId || !sameApp(at, appId)) return;   // the owner or application changed while the dialog was open
      try { await useSalonApplicationStore.getState().removePhoto(assetId, appId); if (stillHere(at)) refreshSaved(); }
      catch (error) { if (stillHere(at) && !error?.stale) { setBanner(error?.unconfirmed ? 'We could not confirm the removal. The photos shown are what the server holds.' : applicationMessage(error)); } }
    } },
    ]);
  };

  // ---- amenities ----
  const addAmenity = () => {
    const problem = amenityProblem(values.amenities, amenityText);
    if (problem) return setErrors(previous => ({ ...previous, amenities: problem }));
    set('amenities', [...values.amenities, amenityText.trim()]);
    setAmenityText('');
  };

  // ---- hours ----
  const setDay = (day, patch) => set('hours', { ...values.hours, [day]: { ...(values.hours[day] || { isClosed: false, openTime: '', closeTime: '' }), ...patch } });

  // ---- conflict ----
  // Keep mine: the saved copy becomes the server's, so unrelated server changes stay and only my differences are sent.
  const decide = keepMineChoice => {
    if (!conflict || conflict.id !== formApp.current) return;       // the open record is not this form's
    const server = valuesFromApplication(conflict);
    // Outside a save (an upload or submit hit a newer revision) the merge is made here, against the last confirmed copy.
    const merge = recon ? { merged: recon.merged, conflicts: recon.conflicts } : reconcileRecovery({ original: saved, local: values, server });
    const next = chooseVersion({ keepMine: keepMineChoice, merged: merge.merged, conflicts: merge.conflicts, server });
    useSalonApplicationStore.getState().resolveConflict(keepMineChoice);
    setValues(next.values); setSaved(next.saved); setRecon(null);
    setBanner(keepMineChoice ? 'Your edits are kept on top of the saved version. Continue to apply them.' : '');
  };
  const keepMine = () => decide(true);
  const useTheirs = () => decide(false);

  return {
    navigation, app, conflict, conflictFailed, routeId, accountPhone, values, step, setStep,
    errors, banner, ready, loadFailed, mapOpen, setMapOpen, picker, setPicker, ops, amenityText,
    setAmenityText, limit, choice, scroll, spots, account, stillHere, editable, working, load, set,
    checkEarlier, startNew, goBackNow, saveAndExit, next, submit, pickPhotos, sendPhoto,
    confirmRemove, addAmenity, setDay, keepMine, useTheirs,
    reloadConflict: () => useSalonApplicationStore.getState().reloadConflict(),
  };
}
