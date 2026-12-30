import React, { useEffect, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

import Colors from '../../constants/Colors';
import useBarberStore from '../../store/useBarberStore';
import useActiveIncomingRequest from '../../hooks/useActiveIncomingRequest';
import navigationRef from '../../navigation/navigationRef';
import useRequestAlert from '../../hooks/useRequestAlert';
import useRespondToRequest from '../../hooks/useRespondToRequest';
import IncomingRequestSheet from './IncomingRequestSheet';
import { t } from '../../utils/barberText';

// Where the request is already on screen with its own buttons, nothing is added on top.
const DETAILS = 'BookingRequestDetails';
// The dashboard has its own card, so the small banner is not repeated there.
const NO_BANNER = ['Dashboard', DETAILS];

const formatTimer = (seconds) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

// A new request on any barber screen: first a large sheet that rings, and a small
// banner once the barber chooses to answer later.
export default function IncomingRequestBanner() {
  const insets = useSafeAreaInsets();
  const { request, secondsLeft } = useActiveIncomingRequest();
  const waiting = useBarberStore((state) => state.waitingRequests?.length || 0);
  const { respond, working } = useRespondToRequest();
  const [laterId, setLaterId] = useState(null);

  const [routeName, setRouteName] = useState(null);
  const [dismissedId, setDismissedId] = useState(null);

  // Track the screen the barber is currently on
  useEffect(() => {
    const update = () =>
      setRouteName(navigationRef.getCurrentRoute()?.name || null);

    update();

    return navigationRef.addListener('state', update);
  }, []);

  const bookingId = request?.bookingId || request?._id;

  const open = !!request && !!bookingId && laterId !== bookingId && routeName !== DETAILS;
  useRequestAlert(open ? bookingId : null);

  if (!request || !bookingId) return null;

  const services = (request.services || [])
    .map((service) => service.name)
    .filter(Boolean)
    .join(', ');

  // The request stays in the queue until it is answered or runs out.
  const handleReview = () => {
    setLaterId(bookingId);

    navigationRef.navigate('Barber', {
      screen: 'BookingRequestDetails',
      params: { bookingId },
    });
  };

  if (open) {
    return (
      <IncomingRequestSheet key={bookingId} request={request} waiting={waiting} working={working}
        time={secondsLeft != null ? formatTimer(secondsLeft) : ''}
        onAccept={() => respond(bookingId, 'ACCEPT')} onReject={reason => respond(bookingId, 'REJECT', reason)}
        onLater={() => setLaterId(bookingId)} onDetails={handleReview} />
    );
  }
  if (dismissedId === bookingId || NO_BANNER.includes(routeName)) return null;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.wrapper, { top: insets.top + 8 }]}
    >
      <View style={styles.banner}>
        <View style={styles.iconTile}>
          <Ionicons name="notifications" size={20} color={Colors.primary} />
        </View>

        <View style={styles.texts}>
          <Text style={styles.title} numberOfLines={1}>
            {t('New booking request')}
            {secondsLeft != null ? ` · ${formatTimer(secondsLeft)}` : ''}
          </Text>

          <Text style={styles.subtitle} numberOfLines={1}>
            {request.customer?.name || t('Customer')}
            {services ? ` · ${services}` : ''}
          </Text>

          <Text style={styles.meta} numberOfLines={1}>
            {request.date}, {request.startTime} - {request.endTime}
          </Text>
        </View>

        <Pressable style={styles.reviewButton} onPress={handleReview}>
          <Text style={styles.reviewText}>Review</Text>
        </Pressable>

        <Pressable
          style={styles.closeButton}
          onPress={() => setDismissedId(bookingId)}
          hitSlop={8}
        >
          <Ionicons name="close" size={18} color={Colors.textMuted} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 1000,
    elevation: 1000,
  },

  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.primary,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.accent,
    padding: 12,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },

  iconTile: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },

  texts: {
    flex: 1,
    marginHorizontal: 10,
  },

  title: {
    color: Colors.accent,
    fontSize: 13,
    fontWeight: '800',
  },

  subtitle: {
    color: Colors.textLight,
    fontSize: 13,
    fontWeight: '600',
    marginTop: 2,
  },

  meta: {
    color: Colors.textMuted,
    fontSize: 11,
    marginTop: 2,
  },

  reviewButton: {
    backgroundColor: Colors.accent,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },

  reviewText: {
    color: Colors.primary,
    fontSize: 12,
    fontWeight: '800',
  },

  closeButton: {
    marginLeft: 8,
  },
});
