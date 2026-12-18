import React, { useEffect, useState } from 'react';
import { Alert, Button, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { atSalon, barberDetail, proposalBody, actionError } from '../../services/appointmentActions';
import useBarberAction from '../../hooks/useBarberAction';
import Colors from '../../constants/Colors';

const field = { borderWidth: 1, borderColor: Colors.textMuted, padding: 12, borderRadius: 10 };

export default function AppointmentOptions({ id }) {
  const navigation = useNavigation();
  const { run, owner, working } = useBarberAction(id);
  const [booking, setBooking] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [reason, setReason] = useState('');
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    let active = true;
    barberDetail(id, owner).then(row => {
      if (!active) return;
      setBooking(row);
      setDate(row.date);
    }).catch(e => { if (active) setError(actionError(e)); });
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => { active = false; clearInterval(timer); };
  }, [id, owner]);

  if (error) return <Text>{error}</Text>;
  if (booking?.status !== 'CONFIRMED') return null;
  const start = atSalon(booking.date, booking.startTime);
  const done = row => {
    Alert.alert('Appointment updated', row.message);
    navigation.goBack();
  };
  if (now >= start + 600000) {
    return <Button title="Mark as no-show" color={Colors.error} disabled={working}
      onPress={() => Alert.alert('Customer did not arrive?', 'The salon will keep the deposit.', [
        { text: 'Back', style: 'cancel' },
        { text: 'Mark no-show', style: 'destructive', onPress: () => run('NO_SHOW', null, done) },
      ])} />;
  }
  if (!(start >= now + 3600000)) return null;
  const body = proposalBody(date.trim(), time.trim(), reason);
  const valid = body && atSalon(body.newDate, body.newStartTime) >= now + 3600000 &&
    (body.newDate !== booking.date || body.newStartTime !== booking.startTime);
  return (
    <View style={{ gap: 10, marginVertical: 16 }}>
      <Button title={editing ? 'Close suggestion' : 'Suggest another time'} color={Colors.primary}
        onPress={() => setEditing(!editing)} disabled={working} />
      {editing && <>
        <Text>Use Karachi time, at least one hour from now. The customer will see your reason.</Text>
        <TextInput style={field} value={date} onChangeText={setDate} maxLength={10}
          placeholder="YYYY-MM-DD" accessibilityLabel="New date" />
        <TextInput style={field} value={time} onChangeText={setTime} maxLength={5}
          placeholder="HH:mm (24-hour)" accessibilityLabel="New start time" />
        <TextInput style={field} value={reason} onChangeText={setReason} multiline maxLength={500}
          placeholder="Reason for the change (3 to 500 characters)" accessibilityLabel="Reason" />
        <Button title="Send suggestion" disabled={working || !valid} color={Colors.primary}
          onPress={() => run('PROPOSE', body, done)} />
      </>}
    </View>
  );
}
