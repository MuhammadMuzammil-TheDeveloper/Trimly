import { ui, touch } from '../../../theme/luxury';

import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  Pressable,
  StatusBar,
  Alert,
  ActivityIndicator,
  Image,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';

import useAuthStore from '../../../store/useAuthStore';
import customerProfileService from '../../../services/customerProfileService';
import Colors from '../../../constants/Colors';
import { holdEdits } from '../../../utils/unsavedEdits';
import { friendlyMessage, toast } from '../../../utils/toast';

const EditCustomerProfileScreen = ({ navigation }) => {
  const { user, token, updateUser } = useAuthStore();

  const [name, setName] = useState(user?.name || '');

  const [focused, setFocused] = useState(null);
  const [loading, setLoading] = useState(false);
  const [photoLoading, setPhotoLoading] = useState(false);

  const unsaved = name.trim() !== (user?.name || '').trim();
  useEffect(() => {
    if (!unsaved) return undefined;
    return holdEdits(leave => Alert.alert(
      'Your profile changes are not saved',
      'Opening Rewards closes this form. If you keep editing, the notice stays in your inbox.',
      [
        { text: 'Keep editing', style: 'cancel' },
        { text: 'Open Rewards', style: 'destructive', onPress: leave },
      ]
    ));
  }, [unsaved]);

  // The form can be left while a save is still on its way.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => { open.current = false; };
  }, []);

  const initials = (user?.name || 'U')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();

  const handleChangePhoto = async () => {
    try {
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!permission.granted) {
        toast.warning('Please allow gallery access to choose a photo.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (result.canceled || !result.assets?.length) {
        return;
      }

      const selectedImage = result.assets[0];

      setPhotoLoading(true);

      const updatedProfile =
        await customerProfileService.uploadProfilePhoto(
          selectedImage,
          token
        );

      updateUser(updatedProfile);

      toast.success('Your profile photo has been updated.');
    } catch (error) {
      toast.error(friendlyMessage(error, "We couldn't upload your photo. Please try again."));
    } finally {
      setPhotoLoading(false);
    }
  };

  const handleRemovePhoto = () => {
    Alert.alert(
      'Remove Profile Photo',
      'Are you sure you want to remove your profile photo?',
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: removePhoto,
        },
      ]
    );
  };

  const removePhoto = async () => {
    try {
      setPhotoLoading(true);

      const updatedProfile =
        await customerProfileService.deleteProfilePhoto(token);

      updateUser(updatedProfile);

      toast.success('Your profile photo has been removed.');
    } catch (error) {
      toast.error(friendlyMessage(error, "We couldn't remove your photo. Please try again."));
    } finally {
      setPhotoLoading(false);
    }
  };

  const handleSave = async () => {
    if (!name.trim()) {
      toast.warning('Please enter your name.');
      return;
    }

    if (name.trim() === user?.name) {
      navigation.goBack();
      return;
    }

    try {
      setLoading(true);

      const updatedProfile =
        await customerProfileService.updateMyProfile(
          { name: name.trim() },
          token
        );

      updateUser(updatedProfile);

      toast.success('Your changes have been saved.');
      if (open.current) navigation.goBack();
    } catch (error) {
      toast.error(friendlyMessage(error, "We couldn't save your changes. Please try again."));
    } finally {
      setLoading(false);
    }
  };

  const hasPhoto = !!user?.profilePhoto;
  // Under a tab bar the bar already keeps clear of the phone's own buttons, so no extra space is needed.
  const aboveTabBar = navigation.getParent?.()?.getState?.()?.type === 'tab';
  const busy = loading || photoLoading;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={Colors.primary} />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Hero */}
          <View style={styles.hero}>
            <View style={styles.ringOuter} />
            <View style={styles.ringInner} />

            <SafeAreaView edges={['top']}>
              <View style={styles.header}>
                <Pressable
                  style={touch(styles.backButton)}
                  onPress={() => navigation.goBack()}
                  hitSlop={8}
                >
                  <Ionicons
                    name="arrow-back"
                    size={20}
                    color={Colors.accent}
                  />
                </Pressable>

                <Text style={styles.headerTitle}>Edit Profile</Text>

                <View style={styles.backButton} />
              </View>
            </SafeAreaView>

            <View style={styles.photoSection}>
              <Pressable
                onPress={handleChangePhoto}
                disabled={busy}
                style={touch(styles.avatarWrap)}
              >
                <View style={styles.avatar}>
                  {hasPhoto ? (
                    <Image
                      source={{ uri: user.profilePhoto }}
                      style={styles.avatarImage}
                    />
                  ) : (
                    <Text style={styles.avatarInitials}>{initials}</Text>
                  )}

                  {photoLoading && (
                    <View style={styles.photoLoadingOverlay}>
                      <ActivityIndicator color={Colors.white} />
                    </View>
                  )}
                </View>

                <View style={styles.cameraBadge}>
                  <Ionicons
                    name="camera"
                    size={15}
                    color={Colors.primary}
                  />
                </View>
              </Pressable>

              {hasPhoto && (
                <Pressable
                  onPress={handleRemovePhoto}
                  disabled={busy}
                  hitSlop={8}
                  style={touch([styles.removePhoto, busy && styles.disabledButton])}
                  accessibilityRole="button"
                >
                  <Ionicons name="trash-outline" size={14} color={ui.c.onChrome} />
                  <Text style={styles.removePhotoText}>Remove Photo</Text>
                </Pressable>
              )}
            </View>
          </View>

          <View style={styles.form}>
            <View>
              <Text style={styles.label}>Full name</Text>
              <View style={[styles.field, focused === 'name' && styles.fieldFocused]}>
                <View style={styles.badge}><Ionicons name="person-outline" size={16} color={Colors.accent} /></View>
                <TextInput
                  style={styles.input}
                  value={name}
                  onChangeText={setName}
                  onFocus={() => setFocused('name')}
                  onBlur={() => setFocused(null)}
                  placeholder="Enter your full name"
                  placeholderTextColor={Colors.textMuted}
                  autoCapitalize="words"
                  accessibilityLabel="Full name"
                />
              </View>
            </View>

            {[
              ['phone', 'call-outline', 'Phone number', user?.phone || 'Phone unavailable'],
              ['email', 'mail-outline', 'Email address', user?.email || 'Email unavailable'],
            ].map(([type, icon, label, shown]) => (
              <View key={type}>
                <Text style={styles.label}>{label}</Text>
                <Pressable
                  style={touch(styles.field)}
                  onPress={() => navigation.navigate('ChangeContact', { type })}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={`Change ${label.toLowerCase()}. Now: ${shown}`}
                >
                  <View style={styles.badge}><Ionicons name={icon} size={16} color={Colors.accent} /></View>
                  <Text style={styles.value} numberOfLines={1}>{shown}</Text>
                  <Text style={styles.changeText}>Change</Text>
                </Pressable>
              </View>
            ))}

            <Text style={styles.note}>
              Changing these needs a verification code. Each can be changed once every 15 days.
            </Text>
          </View>
        </ScrollView>

        {/* Save bar */}
        <SafeAreaView edges={aboveTabBar ? [] : ['bottom']} style={styles.footer}>
          <Pressable
            style={touch([styles.saveButton, busy && styles.disabledButton])}
            hitSlop={8}
            onPress={handleSave}
            disabled={busy}
          >
            {loading ? (
              <ActivityIndicator color={Colors.primary} />
            ) : (
              <Text style={styles.saveButtonText}>Save Changes</Text>
            )}
          </Pressable>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </View>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: { flex: 1, ...ui.canvas },
  scrollContent: { paddingBottom: 24 },

  hero: { paddingBottom: 28, overflow: 'hidden', ...ui.hero },

  ringOuter: {
    position: 'absolute',
    width: 230,
    height: 230,
    borderRadius: 115,
    borderWidth: 1,
    borderColor: 'rgba(229,184,117,0.12)',
    right: -90,
    top: 40,
  },

  ringInner: {
    position: 'absolute',
    width: 150,
    height: 150,
    borderRadius: 75,
    borderWidth: 1,
    borderColor: 'rgba(229,184,117,0.12)',
    right: -50,
    top: 80,
  },

  header: {
    height: 58,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  backButton: {
    width: 40,
    height: 40,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: 'rgba(229,184,117,0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  headerTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.textLight,
  },

  photoSection: {
    alignItems: 'center',
    marginTop: 8,
    gap: 14,
  },

  avatarWrap: {
    width: 112,
    height: 112,
  },

  avatar: {
    width: 112,
    height: 112,
    borderRadius: 56,
    backgroundColor: Colors.surfaceDarkSecondary,
    borderWidth: 2,
    borderColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },

  avatarImage: {
    width: '100%',
    height: '100%',
  },

  avatarInitials: {
    fontSize: 34,
    fontWeight: '700',
    fontFamily: 'serif',
    color: Colors.accent,
  },

  photoLoadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  cameraBadge: {
    position: 'absolute',
    right: 0,
    bottom: 2,
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.accent,
    borderWidth: 3,
    borderColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },

  removePhoto: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 34, paddingHorizontal: 14,
    borderRadius: 17, borderWidth: 1, borderColor: Colors.accent, backgroundColor: Colors.surfaceDarkSecondary },
  removePhotoText: { fontSize: 12, fontWeight: '700', color: ui.c.onChrome },

  form: { paddingHorizontal: 20, marginTop: 24, gap: 18 },
  label: { fontSize: 13, fontWeight: '600', color: Colors.textSecondary, marginBottom: 6 },
  field: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, ...ui.field,
    minHeight: 52 },
  badge: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
    backgroundColor: Colors.hero },
  fieldFocused: { borderColor: Colors.secondary },
  input: { flex: 1, paddingHorizontal: 0, paddingVertical: 10, fontSize: 13, color: Colors.primary },
  value: { flex: 1, fontSize: 13, color: Colors.primary },
  changeText: { color: Colors.textGold, fontSize: 13, fontWeight: '700' },
  note: { fontSize: 12, lineHeight: 17, fontWeight: '600', color: Colors.primary, textAlign: 'center' },

  footer: { paddingHorizontal: 20, paddingTop: 6, paddingBottom: 28, alignItems: 'center', ...ui.canvas },
  saveButton: { ...ui.action, height: 38, minHeight: 38, paddingHorizontal: 28 },
  disabledButton: { opacity: 0.6 },
  saveButtonText: { color: Colors.accent, fontSize: 13, fontWeight: '700' },
});

export default EditCustomerProfileScreen;
