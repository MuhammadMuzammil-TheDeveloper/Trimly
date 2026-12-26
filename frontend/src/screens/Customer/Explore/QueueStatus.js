import React, { useCallback, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { Button, Panel, State, useAction, useResource, ui } from '../../../components/shared/Panel';
import useAuthStore from '../../../store/useAuthStore';
import { request } from '../../../services/apiRequest';
import bookingService from '../../../services/bookingService';
import { statusOf } from '../../../utils/responseUtils';
import { openRebook } from '../../../utils/rebook';
import useLiveRefresh from '../../../hooks/useLiveRefresh';
import { STILL_SAVING, holdEdits } from '../../../utils/unsavedEdits';

const signedIn = token => !!token && useAuthStore.getState().token === token;
const validWaiting = row => typeof row?.queueId === 'string' && row.queueId.trim() &&
  row.status === 'WAITING' && !row.promotedBookingId && Number.isInteger(row.position) && row.position > 0;

export async function currentQueue(token) {
  const reply = await bookingService.getMyQueue(token);
  if (reply?.success !== true || (reply.data !== null && !validWaiting(reply.data))) {
    throw new Error('Could not verify your queue position.');
  }
  return reply.data;
}

export function QueueCard({ token, refreshBookings, refreshing }) {
  const [entry, setEntry] = useState(null);
  const [open, setOpen] = useState(null);
  const [failed, setFailed] = useState(false);
  const last = React.useRef(null);
  const version = React.useRef(0);
  const load = async () => {
    if (open || !signedIn(token)) return;
    const seq = ++version.current;
    try {
      const saved = await currentQueue(token);
      if (!signedIn(token) || seq !== version.current) return;
      setFailed(false);
      setEntry(saved);
      if (last.current && !saved) refreshBookings();
      last.current = saved;
    } catch {
      if (signedIn(token) && seq === version.current) setFailed(true);
    }
  };
  React.useEffect(() => () => { version.current++; }, [token, open]);
  useLiveRefresh(load, open ? 0 : 15000, token + ':' + !!open);
  React.useEffect(() => { if (refreshing) load(); }, [refreshing]);
  if (!entry && !failed && !open) return null;
  const close = () => {
    last.current = null;
    setOpen(null);
    setEntry(null);
    refreshBookings();
  };
  return <View style={{ marginHorizontal: 18, marginVertical: 8 }}>
    {failed ? <Button title="Queue unavailable · Retry" onPress={load} />
      : entry && <Button title={'Queue position ' + entry.position + ' · View queue'} onPress={() => setOpen(entry)} />}
    {open && <QueueStatus entry={open} token={token} close={close} onRebook={close} />}
  </View>;
}

export async function readQueue(token, id) {
  if (!signedIn(token) || !id) throw new Error('Sign in again.');
  let queue;
  try {
    queue = await request(token, 'GET', 'bookings/queue/' + encodeURIComponent(id));
  } catch (error) {
    // Expiry and leaving both remove the row from the detail query.
    if (error.response?.status === 404 && signedIn(token)) return { unavailable: true };
    throw error;
  }
  if (!signedIn(token) || queue.queueId !== id ||
      !['WAITING', 'PROMOTED', 'EXPIRED', 'CANCELLED'].includes(queue.status) ||
      (queue.status === 'WAITING' && !validWaiting(queue)) ||
      (queue.status === 'PROMOTED') !== !!queue.promotedBookingId) {
    throw new Error('Queue details unavailable.');
  }
  if (!queue.promotedBookingId) return { queue };
  const booking = await request(token, 'GET', 'bookings/' + encodeURIComponent(queue.promotedBookingId));
  if (!signedIn(token) || !statusOf(booking) || (booking._id || booking.bookingId) !== queue.promotedBookingId) {
    throw new Error('Refresh My Bookings to see the new appointment.');
  }
  return { queue, booking };
}

export default function QueueStatus({ entry, token, close, onRebook }) {
  const here = React.useRef(false);
  React.useEffect(() => {
    here.current = true;
    return () => { here.current = false; };
  }, []);
  const current = () => here.current && signedIn(token);
  const result = useResource(useCallback(() => readQueue(token, entry.queueId), [token, entry.queueId]));
  const { queue, booking, unavailable } = result.data || {};
  const action = useAction();
  const [left, setLeft] = useState(null);
  // Opening a review request leaves Upcoming, which would remove this panel during a write.
  React.useEffect(() => (action.busy ? holdEdits(() => Alert.alert(...STILL_SAVING), 'review') : undefined), [action.busy]);
  // A waiting place can be promoted or taken at any time, so read it while open.
  const watching = !left && !!queue && statusOf(queue) === 'WAITING' && !action.busy;
  useLiveRefresh(() => (watching ? result.refresh() : null), 10000, watching);

  const leave = () => Alert.alert('Leave the queue?', 'You will lose your place.', [
    { text: 'Stay', style: 'cancel' },
    { text: 'Leave queue', style: 'destructive', onPress: () => action.run(async () => {
      try {
        if (!current()) return;
        const reply = await bookingService.leaveQueue(entry.queueId, token);
        if (!current()) return;
        if (reply?.success !== true || reply.data?.queueId !== entry.queueId) {
          throw new Error('Leaving was not confirmed. Check the queue again.');
        }
        setLeft(reply.data);
      } catch (error) {
        if (current()) await result.reload();
        throw error;
      }
    }) },
  ]);

  const rebook = left?.rebook || (queue?.status === 'EXPIRED' ? queue.rebook : null);

  return <Panel title="Booking queue" onClose={close} busy={action.busy}>
    {result.loading && entry.position != null && <Text style={ui.muted}>Initial position {entry.position}</Text>}
    <State result={result}>
      {left ? <Text style={ui.label}>You left the queue</Text>
        : unavailable ? <Text style={ui.text}>This queue entry is no longer available. Check My Bookings.</Text>
        : booking ? <>
        <Text style={ui.label}>Appointment created</Text>
        <Text style={ui.gold}>{statusOf(booking).replace(/_/g, ' ')}</Text>
        <Text style={ui.text}>Continue in My Bookings.</Text>
      </> : queue && <>
        <Text style={ui.label}>{statusOf(queue).replace(/_/g, ' ')}</Text>
        {!left && statusOf(queue) === 'WAITING' && <Text style={ui.text}>Position {queue.position}. No appointment has been created yet.</Text>}
        <Text style={ui.muted}>{String(queue.bookingDate || '').slice(0, 10)} {queue.startTime}</Text>
        <Button title="Refresh queue" disabled={action.busy} onPress={result.reload} />
        {!left && statusOf(queue) === 'WAITING' &&
          <Button title="Leave queue" danger disabled={action.busy} onPress={leave} />}
      </>}
    </State>
    {!!rebook && <Button title="Choose another time" disabled={action.busy}
      onPress={() => action.run(async () => {
        if (current() && await openRebook(rebook, token, current) && current()) onRebook();
      })} />}
    {!!action.error && <Text style={ui.error}>{action.error}</Text>}
    <Button title="View my bookings" disabled={action.busy} onPress={close} />
  </Panel>;
}
