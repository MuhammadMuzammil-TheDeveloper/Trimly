import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import Colors from '../../constants/Colors';
import { Button, ui } from '../../components/shared/Panel';
import useOwnerSalonStore, { activeSalonId } from '../../store/useOwnerSalonStore';

// Shows why salon actions are unavailable, and which salon they apply to.
export default function SalonPicker({ disabled }) {
  const { salons, selectedId, loading, loaded, error, load, select } = useOwnerSalonStore();
  const active = activeSalonId({ salons, selectedId });

  useEffect(() => {
    if (!loaded) load();
  }, []);

  if (loading) return <ActivityIndicator color={Colors.secondary} style={styles.box} />;

  if (error) {
    return (
      <View style={[ui.card, styles.box]}>
        <Text style={ui.error}>
          Your salons could not be loaded. {error}
        </Text>
        <Button title="Retry" onPress={load} />
      </View>
    );
  }

  if (loaded && salons.length === 0) {
    return (
      <View style={[ui.card, styles.box]}>
        <Text style={ui.muted}>No salon is registered to this account.</Text>
        <Button title="Check again" onPress={load} />
      </View>
    );
  }

  if (salons.length === 1) return <Text style={ui.label}>{salons[0].name}</Text>;

  return (
    <View style={[ui.card, styles.box]}>
      <Text style={ui.label}>{active ? 'Salon' : 'Choose a salon'}</Text>
      {salons.map((salon) => (
        <Button disabled={disabled} key={salon._id} title={(salon._id === active ? 'Selected: ' : '') + salon.name}
          onPress={() => select(salon._id)} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginBottom: 14 },
});
