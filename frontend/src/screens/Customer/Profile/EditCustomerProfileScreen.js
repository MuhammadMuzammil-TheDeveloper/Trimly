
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

const EditCustomerProfileScreen = ({ navigation }) => {
  const { user, token, updateUser } = useAuthStore();

  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');

  const [focused, setFocused] = useState(null);
  const [loading, setLoading] = useState(false);
  const [photoLoading, setPhotoLoading] = useState(false);

  const unsaved = name.trim() !== (user?.name || '').trim() ||
    phone.trim() !== (user?.phone || '').trim();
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
        Alert.alert(
          'Permission Required',
          'Please allow gallery access to select a profile photo.'
        );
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

      Alert.alert('Success', 'Your profile photo has been updated.');
    } catch (error) {
      Alert.alert(
        'Upload Failed',
        error.response?.data?.error?.message ||
          error.response?.data?.message ||
          'Unable to upload your profile photo.'
      );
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

      Alert.alert('Success', 'Your profile photo has been removed.');
    } catch (error) {
      Alert.alert(
        'Removal Failed',
        error.response?.data?.error?.message ||
          error.response?.data?.message ||
          'Unable to remove your profile photo.'
      );
    } finally {
      setPhotoLoading(false);
    }
  };

  const handleSave = async () => {
    if (!name.trim() || !phone.trim()) {
      Alert.alert(
        'Invalid Details',
        'Name and phone are required.'
      );
      return;
    }

    if (
      name.trim() === user?.name &&
      phone.trim() === user?.phone
    ) {
      navigation.goBack();
      return;
    }

    try {
      setLoading(true);

      const updatedProfile =
        await customerProfileService.updateMyProfile(
          {
            name: name.trim(),
            phone: phone.trim(),
          },
          token
        );

      updateUser(updatedProfile);

      Alert.alert('Success', 'Your profile has been updated.');
      if (open.current) navigation.goBack();
    } catch (error) {
      Alert.alert(
        'Update Failed',
        error.response?.data?.error?.message ||
          error.response?.data?.message ||
          'Unable to update your profile.'
      );
    } finally {
      setLoading(false);
    }
  };

  const hasPhoto = !!user?.profilePhoto;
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
                  style={styles.backButton}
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
                style={styles.avatarWrap}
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
                >
                  <Text style={styles.removePhotoText}>Remove Photo</Text>
                </Pressable>
              )}
            </View>
          </View>

          {/* Form */}
          <View style={styles.card}>
            <Text style={styles.heading}>Personal Information</Text>

            <View style={[styles.field, focused === 'name' && styles.fieldFocused]}>
              <Ionicons
                name="person-outline"
                size={19}
                color={focused === 'name' ? Colors.secondary : Colors.textMuted}
              />
              <View style={styles.fieldBody}>
                <Text style={styles.label}>Full name</Text>
                <TextInput
                  style={styles.input}
                  value={name}
                  onChangeText={setName}
                  onFocus={() => setFocused('name')}
                  onBlur={() => setFocused(null)}
                  placeholder="Enter your full name"
                  placeholderTextColor={Colors.textMuted}
                  autoCapitalize="words"
                />
              </View>
            </View>

            <View style={[styles.field, focused === 'phone' && styles.fieldFocused]}>
              <Ionicons
                name="call-outline"
                size={19}
                color={focused === 'phone' ? Colors.secondary : Colors.textMuted}
              />
              <View style={styles.fieldBody}>
                <Text style={styles.label}>Phone number</Text>
                <TextInput
                  style={styles.input}
                  value={phone}
                  onChangeText={setPhone}
                  onFocus={() => setFocused('phone')}
                  onBlur={() => setFocused(null)}
                  placeholder="Enter your phone number"
                  placeholderTextColor={Colors.textMuted}
                  keyboardType="phone-pad"
                />
              </View>
            </View>

            <View style={[styles.field, styles.fieldLocked]}>
              <Ionicons
                name="mail-outline"
                size={19}
                color={Colors.textMuted}
              />
              <View style={styles.fieldBody}>
                <Text style={styles.label}>Email address</Text>
                <Text style={styles.emailText} numberOfLines={1}>
                  {user?.email || 'Email unavailable'}
                </Text>
              </View>
              <Ionicons
                name="lock-closed-outline"
                size={16}
                color={Colors.textMuted}
              />
            </View>

            <Text style={styles.emailNote}>
              Email address cannot be changed here.
            </Text>
          </View>
        </ScrollView>

        {/* Save bar */}
        <SafeAreaView edges={['bottom']} style={styles.footer}>
          <Pressable
            style={[styles.saveButton, busy && styles.disabledButton]}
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

  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },

  scrollContent: {
    paddingBottom: 24,
  },

  hero: {
    backgroundColor: Colors.primary,
    paddingBottom: 64,
    borderBottomLeftRadius: 32,
    borderBottomRightRadius: 32,
    overflow: 'hidden',
  },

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

  removePhotoText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.textMuted,
  },

  card: {
    marginTop: -40,
    marginHorizontal: 20,
    padding: 20,
    borderRadius: 22,
    backgroundColor: Colors.surface,
    shadowColor: '#2A1F12',
    shadowOpacity: 0.08,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },

  heading: {
    fontSize: 21,
    fontWeight: '700',
    fontFamily: 'serif',
    color: Colors.primary,
    marginBottom: 18,
  },

  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    minHeight: 62,
    paddingHorizontal: 15,
    paddingVertical: 8,
    marginBottom: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.background,
  },

  fieldFocused: {
    borderColor: Colors.secondary,
    backgroundColor: Colors.surface,
  },

  fieldLocked: {
    backgroundColor: Colors.surfaceSecondary,
    borderColor: Colors.surfaceSecondary,
    marginBottom: 0,
  },

  fieldBody: {
    flex: 1,
  },

  label: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.textSecondary,
  },

  input: {
    paddingVertical: 2,
    paddingHorizontal: 0,
    fontSize: 15,
    fontWeight: '500',
    color: Colors.primary,
  },

  emailText: {
    paddingVertical: 4,
    fontSize: 15,
    color: Colors.textSecondary,
  },

  emailNote: {
    fontSize: 11,
    color: Colors.textMuted,
    marginTop: 9,
    marginLeft: 4,
  },

  footer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 8,
    backgroundColor: Colors.background,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },

  saveButton: {
    height: 54,
    borderRadius: 15,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },

  disabledButton: {
    opacity: 0.6,
  },

  saveButtonText: {
    color: Colors.accent,
    fontSize: 15,
    fontWeight: '700',
  },
});

export default EditCustomerProfileScreen;
