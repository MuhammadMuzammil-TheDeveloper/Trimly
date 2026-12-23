import React, { useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StatusBar,
  StyleSheet, Text, TextInput, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import Colors from '../../constants/Colors';
import useBarberStore from '../../store/useBarberStore';
import useAuthStore from '../../store/useAuthStore';
import { accountOf } from '../../utils/bookingUtils';
import {
  BIO_MAX, SPECIALTY_MAX, addSpecialty, profileBody, sameProfile,
} from '../../utils/barberProfileForm';

// Bio and specialties of the signed-in barber (PUT /api/barber/profile).
export default function BarberEditAboutScreen({ navigation }) {
  const profile = useBarberStore(state => state.barberProfile);
  const updateMyProfile = useBarberStore(state => state.updateMyProfile);
  const account = useRef(accountOf(useAuthStore.getState())).current;
  const sending = useRef(false);

  const [bio, setBio] = useState(profile?.bio || '');
  const [specialties, setSpecialties] = useState(
    Array.isArray(profile?.specialties) ? profile.specialties : []);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [uncertain, setUncertain] = useState(false);

  const add = () => {
    const next = addSpecialty(specialties, draft);
    if (next.error) { setError(next.error); return; }
    setError('');
    setSpecialties(next.list);
    setDraft('');
  };

  const remove = item => { setError(''); setSpecialties(list => list.filter(value => value !== item)); };

  const changed = !sameProfile(profile, bio, specialties);

  const save = async () => {
    if (sending.current || saving || uncertain) return;
    // Text still in the box counts as an added specialty.
    let list = specialties;
    if (draft.trim()) {
      const next = addSpecialty(list, draft);
      if (next.error) { setError(next.error); return; }
      list = next.list;
    }
    const form = profileBody(bio, list);
    if (form.error) { setError(form.error); return; }
    if (accountOf(useAuthStore.getState()) !== account) return;

    sending.current = true;
    setSaving(true);
    setError('');
    try {
      const result = await updateMyProfile(form.body);
      if (accountOf(useAuthStore.getState()) !== account) return;
      if (result.success) {
        Alert.alert('Profile saved', 'Your bio and specialties are updated.');
        navigation.goBack();
      } else if (result.uncertain) {
        // Never send it again until the barber has looked at the profile.
        setUncertain(true);
        setError(result.error);
      } else {
        setError(result.error);
      }
    } finally {
      sending.current = false;
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <StatusBar barStyle="light-content" backgroundColor={Colors.primary} />
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={10} disabled={saving}
          onPress={() => navigation.goBack()} style={styles.back}>
          <Ionicons name="arrow-back" size={22} color={Colors.textLight} />
        </Pressable>
        <Text style={styles.title}>About & specialties</Text>
        <View style={styles.back} />
      </View>

      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <Text style={styles.label}>Bio</Text>
            <TextInput
              value={bio}
              onChangeText={text => { setBio(text); setError(''); }}
              editable={!saving && !uncertain}
              multiline
              maxLength={BIO_MAX}
              placeholder="Tell customers about your experience"
              placeholderTextColor={Colors.textMuted}
              style={[styles.input, styles.bio]}
              textAlignVertical="top"
              accessibilityLabel="Bio"
            />
            <Text style={styles.count}>{bio.length} / {BIO_MAX}</Text>

            <Text style={[styles.label, styles.gap]}>Specialties</Text>
            <View style={styles.chips}>
              {specialties.map(item => (
                <Pressable key={item} accessibilityRole="button" accessibilityLabel={`Remove ${item}`}
                  disabled={saving || uncertain} onPress={() => remove(item)} style={styles.chip}>
                  <Text style={styles.chipText}>{item}</Text>
                  <Ionicons name="close" size={14} color={Colors.primary} />
                </Pressable>
              ))}
              {specialties.length === 0 && <Text style={styles.muted}>No specialties added yet.</Text>}
            </View>
            <View style={styles.addRow}>
              <TextInput
                value={draft}
                onChangeText={text => { setDraft(text); setError(''); }}
                editable={!saving && !uncertain}
                maxLength={SPECIALTY_MAX}
                placeholder="e.g. Fade cuts"
                placeholderTextColor={Colors.textMuted}
                onSubmitEditing={add}
                returnKeyType="done"
                style={[styles.input, styles.flex]}
                accessibilityLabel="New specialty"
              />
              <Pressable accessibilityRole="button" accessibilityLabel="Add specialty"
                disabled={saving || uncertain} onPress={add} style={styles.addButton}>
                <Ionicons name="add" size={22} color={Colors.white} />
              </Pressable>
            </View>

            {!!error && <Text style={styles.error}>{error}</Text>}
          </View>
        </ScrollView>

        <View style={styles.bar}>
          {uncertain ? (
            <Pressable accessibilityRole="button" onPress={() => navigation.goBack()} style={styles.save}>
              <Text style={styles.saveText}>Back to profile</Text>
            </Pressable>
          ) : (
            <Pressable accessibilityRole="button" disabled={saving || (!changed && !draft.trim())} onPress={save}
              style={[styles.save, (saving || (!changed && !draft.trim())) && styles.dim]}>
              {saving ? <ActivityIndicator color={Colors.white} /> : <Text style={styles.saveText}>Save changes</Text>}
            </Pressable>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safe: { flex: 1, backgroundColor: Colors.background },
  header: {
    backgroundColor: Colors.primary, height: 58, paddingHorizontal: 16, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'space-between',
  },
  back: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16, fontWeight: '600', color: Colors.textLight },
  body: { padding: 20 },
  card: { backgroundColor: Colors.surface, borderRadius: 20, padding: 20 },
  label: { fontSize: 13, fontWeight: '700', color: Colors.primary, marginBottom: 8 },
  gap: { marginTop: 22 },
  input: {
    borderWidth: 1, borderColor: Colors.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12,
    fontSize: 15, color: Colors.text, backgroundColor: Colors.white,
  },
  bio: { minHeight: 120 },
  count: { alignSelf: 'flex-end', marginTop: 6, fontSize: 12, color: Colors.textMuted },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: 16, backgroundColor: Colors.surfaceDarkSecondary + '22', borderWidth: 1, borderColor: Colors.accent,
  },
  chipText: { fontSize: 13, color: Colors.primary, fontWeight: '600' },
  muted: { fontSize: 13, color: Colors.textMuted },
  addRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  addButton: {
    width: 46, height: 46, borderRadius: 12, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center',
  },
  error: { marginTop: 14, color: Colors.error, fontSize: 13 },
  bar: { padding: 16, backgroundColor: Colors.surface, borderTopWidth: 1, borderTopColor: Colors.border },
  save: { height: 50, borderRadius: 14, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  saveText: { color: Colors.white, fontSize: 15, fontWeight: '700' },
  dim: { opacity: 0.45 },
});
