import React, { useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemedStyles } from '../../theme/useTheme';
import { publicPhotos, sizedPhoto } from '../../utils/salonMap';
import { ActionButton } from '../ui/Controls';
import SalonThumb from './SalonThumb';

const labels = {
  CONFIRMED: 'Confirmed', COMPLETED: 'Completed', PENDING_BARBER: 'Awaiting barber',
  PENDING_BARBER_APPROVAL: 'Awaiting approval', PENDING_CUSTOMER: 'Awaiting payment',
  PENDING_CUSTOMER_RESCHEDULE: 'New time proposed', IN_PROGRESS: 'In progress',
  NO_SHOW: 'No-show', ACCEPTED: 'Accepted', PENDING: 'Pending', CANCELLED: 'Cancelled',
  EXPIRED: 'Expired', REJECTED: 'Rejected',
};

function Badge({ status, s }) {
  const good = ['CONFIRMED', 'COMPLETED'].includes(status);
  const ended = ['EXPIRED', 'CANCELLED', 'REJECTED', 'NO_SHOW'].includes(status);
  const tone = good ? s.good : ended ? s.ended : s.waiting;
  return (
    <View style={[s.badge, tone]}>
      <Ionicons name={good ? 'checkmark-circle' : ended ? 'close-circle' : 'time-outline'}
        size={16} color={tone.color} accessible={false} />
      <Text style={[s.badgeText, { color: tone.color }]}>{labels[status] || status.replace(/_/g, ' ')}</Text>
    </View>
  );
}

function Cover({ photos, name, address, status, s }) {
  const [failed, setFailed] = useState([]);
  const uri = photos.slice(0, 3).flatMap(url => [sizedPhoto(url, 900, 520), url]).find(url => !failed.includes(url));
  return (
    <View style={[s.cover, !!uri && s.withPhoto]}>
      {uri ? <Image source={{ uri }} resizeMode="cover" accessible={false} style={s.image}
        onError={() => setFailed(previous => [...previous, uri])} /> : null}
      <View style={s.coverTop}>
        <Badge status={status} s={s} />
        {!uri && <Ionicons name="storefront-outline" size={28} color={s.name.color} accessible={false} />}
      </View>
      <View style={[s.caption, !!uri && s.shade]}>
        <Text style={s.name} accessibilityRole="header">{name}</Text>
        {!!address && <View style={s.inline}>
          <Ionicons name="location" size={15} color={s.address.color} accessible={false} />
          <Text style={s.address} numberOfLines={2}>{address}</Text>
        </View>}
      </View>
    </View>
  );
}

const amount = value => Number.isFinite(value) && value >= 0 ? 'Rs. ' + value.toLocaleString('en-PK') : 'Unavailable';
const serviceName = item => item?.name || item?.serviceName || 'Service';

export default function BookingTicket({ booking, card, featured, highlighted, photos, date, time, end, children, actions }) {
  const s = useThemedStyles(styles);
  const [expanded, setExpanded] = useState(false);
  const { salon, barberName, barberPhoto, services, status } = card;
  const name = salon.name || booking.branchName || booking.salonName || 'Salon';
  const address = [salon.address, salon.location, booking.salonAddress, salon.area].find(v => typeof v === 'string' && v.trim());
  const minutes = services.length && services.every(item => Number.isInteger(item?.durationMinutes) && item.durationMinutes > 0)
    ? services.reduce((sum, item) => sum + item.durationMinutes, 0) : null;
  const toggle = () => setExpanded(value => !value);
  const show = expanded ? 'Hide details' : 'View appointment';
  return (
    <View key={card.bookingId} style={[s.ticket, highlighted && s.highlighted]}>
      {featured ? (
        <>
          <Cover photos={photos} name={name} address={address} status={status} s={s} />
          <View style={s.when}>
            <View style={s.inline}>
              <Ionicons name="calendar-outline" size={20} color={s.value.color} />
              <Text style={s.value}>{date}</Text>
            </View>
            <View style={s.inline}>
              <Ionicons name="time-outline" size={20} color={s.value.color} />
              <Text style={s.value}>{time || 'Time unavailable'}</Text>
            </View>
          </View>
          <View style={s.tear} accessible={false}>
            <View style={s.notch} /><View style={s.dash} /><View style={s.notch} />
          </View>
          <View style={s.service}>
            <SalonThumb name={barberName} photos={publicPhotos({ coverPhoto: barberPhoto })} size={52} radius={26} />
            <View style={s.flex}>
              <Text style={s.serviceName} numberOfLines={2}>{services.map(serviceName).join(' + ') || 'Appointment'}</Text>
              <Text style={s.detail}>{barberName}{minutes ? '  ·  ' + minutes + ' min' : ''}</Text>
            </View>
          </View>
        </>
      ) : (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded }}
          accessibilityHint={show} onPress={toggle} style={({ pressed }) => [s.compact, pressed && s.pressed]}>
          <SalonThumb name={name} photos={photos} size={62} />
          <View style={s.flex}>
            <Text style={s.serviceName}>{name}</Text>
            <Text style={s.detail}>{[date, time].filter(Boolean).join('  ·  ')}</Text>
            <Badge status={status} s={s} />
          </View>
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={20} color={s.value.color} />
        </Pressable>
      )}
      {featured && <View style={s.cta}>
        <ActionButton label={show} icon={expanded ? 'chevron-up' : 'arrow-forward'} onPress={toggle} />
      </View>}
      {expanded && (
        <View style={s.details}>
          {!featured && !!address && <Text style={s.detail}>{address}</Text>}
          <Text style={s.detail}>{[barberName, [time, end].filter(Boolean).join(' – ')].filter(Boolean).join('  ·  ')}</Text>
          {services.map((service, i) => (
            <View style={s.pair} key={service?._id || i}>
              <Text style={s.detail}>{serviceName(service)}</Text>
              <Text style={s.detail}>{amount(service?.price)}</Text>
            </View>
          ))}
          <View style={s.pair}><Text style={s.value}>Total</Text><Text style={s.value}>{amount(booking.totalAmount)}</Text></View>
          {status === 'CONFIRMED' && !!booking.appointmentCode && (
            <View style={s.pair}><Text style={s.detail}>Appointment code</Text><Text selectable style={s.value}>{booking.appointmentCode}</Text></View>
          )}
          {children}
        </View>
      )}
      {actions}
    </View>
  );
}

function styles({ colors: c, typography: t, radius: r, spacing: p, shadows, luxury }) {
  return {
    highlighted: { borderWidth: 2, borderColor: c.goldOnCard },
    ticket: { ...luxury.raised, borderWidth: 1, borderColor: luxury.gold, backgroundColor: c.card, borderRadius: r.card, overflow: 'hidden' },
    cover: { backgroundColor: c.chrome, justifyContent: 'space-between', gap: p.md },
    withPhoto: { minHeight: 194 },
    image: { position: 'absolute', width: '100%', height: '100%' },
    coverTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: p.md, paddingBottom: 0 },
    caption: { paddingHorizontal: p.lg, paddingVertical: p.md, gap: p.xs },
    shade: { backgroundColor: c.photoShade },
    name: { ...t.heading, ...shadows.photoText, color: c.onPhoto },
    address: { ...t.body, ...shadows.photoText, color: c.onPhoto, flexShrink: 1 },
    badge: { flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', gap: p.xs,
      paddingHorizontal: p.sm, paddingVertical: p.xs, borderRadius: r.pill, flexShrink: 1 },
    badgeText: { ...t.caption, fontWeight: '700', flexShrink: 1 },
    good: { backgroundColor: c.success, color: c.onSuccess },
    ended: { backgroundColor: c.error, color: c.onError },
    waiting: { backgroundColor: c.warning, color: c.onWarning },
    when: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-around', padding: p.md, gap: p.sm },
    inline: { flexDirection: 'row', alignItems: 'center', gap: p.xs, maxWidth: '100%' },
    value: { ...t.label, color: c.onCard, fontWeight: '700', flexShrink: 1 },
    tear: { flexDirection: 'row', alignItems: 'center', marginHorizontal: -9, height: 8 },
    notch: { width: 18, height: 18, borderRadius: 9, backgroundColor: c.background },
    dash: { flex: 1, borderWidth: 1, borderColor: c.cardDivider, borderStyle: 'dashed', height: 1 },
    service: { flexDirection: 'row', alignItems: 'center', gap: p.md, padding: p.lg },
    serviceName: { ...t.subheading, color: c.onCard },
    detail: { ...t.caption, color: c.onCardMuted, flexShrink: 1 },
    flex: { flex: 1, gap: p.xs },
    compact: { padding: p.md, flexDirection: 'row', alignItems: 'center', gap: p.md },
    pressed: { opacity: 0.72 },
    cta: { paddingHorizontal: p.md, paddingBottom: p.md },
    details: { marginHorizontal: p.lg, paddingVertical: p.md, borderTopWidth: 1, borderColor: c.cardDivider, gap: p.sm },
    pair: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: p.sm },
  };
}
