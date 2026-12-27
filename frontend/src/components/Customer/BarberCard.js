import React from 'react';
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemedStyles } from '../../theme/useTheme';
import { barberStatus, ratingLabel } from '../../utils/recommendations';
import { initialsOf } from '../../utils/salonMap';

export const barberName = barber =>
  barber?.userId?.name || barber?.user?.name || barber?.name || barber?.fullName || 'Barber';

export const barberPhoto = (barber) => {
  const photo = barber?.userId?.profilePhoto || barber?.user?.profilePhoto || barber?.profilePhoto;
  return typeof photo === 'string' ? photo : photo?.url || photo?.secure_url || null;
};

export const barberSkills = barber => (Array.isArray(barber?.specialties) ? barber.specialties : [])
  .map(item => (typeof item === 'string' ? item : item?.name)).filter(Boolean).join(', ');

export function BarberAvatar({ name, photo, size = 58 }) {
  const styles = useThemedStyles(makeStyles);
  const shape = { width: size, height: size, borderRadius: size / 2 };
  return (
    // The initials stay underneath, so a photo that fails leaves them visible.
    <View style={[styles.avatar, shape]}>
      <Text style={styles.initials} allowFontScaling={false}>{initialsOf(name)}</Text>
      {!!photo && <Image source={{ uri: photo }} style={[styles.photo, shape]} accessible={false} />}
    </View>
  );
}

// One member of the team. A bookable barber can be chosen here for the booking screen.
export default function BarberCard({ barber, chosen, onChoose, saved, saving, onSave, onReviews, reminding, onRemind }) {
  const styles = useThemedStyles(makeStyles);
  const name = barberName(barber);
  const skills = barberSkills(barber);
  const info = barber.recommendation?.availability;
  const status = barberStatus(barber.group, { ...info, backAt: barber.currentBreak?.endTime || info?.backAt });
  // The service already combined the group, the break and the server's answer.
  const bookable = barber.isAvailable === true;
  const label = barber.group === 'available' && !bookable ? 'Unavailable' : status.label;
  return (
    <View style={[styles.card, chosen && styles.cardChosen]}>
      <View style={styles.top}>
        <Pressable style={({ pressed }) => [styles.person, pressed && styles.pressed]} onPress={onChoose} disabled={!bookable} accessibilityRole="radio"
          accessibilityState={{ checked: !!chosen, disabled: !bookable }}
          accessibilityLabel={[name, label, skills].filter(Boolean).join(', ')}>
          <BarberAvatar name={name} photo={barberPhoto(barber)} />
          <View style={styles.text}>
            <Text style={styles.name} numberOfLines={2}>{name}</Text>
            <Text style={[styles.status, bookable && styles.statusBookable]}>{label}</Text>
            {!!skills && <Text style={styles.detail} numberOfLines={2}>{skills}</Text>}
          </View>
          {bookable && (
            <Ionicons name={chosen ? 'checkmark-circle' : 'ellipse-outline'} size={25}
              color={chosen ? styles.ink.color : styles.detail.color} />
          )}
        </Pressable>
      </View>
      <View style={styles.actions}>
        <Pressable style={({ pressed }) => [styles.action, pressed && styles.pressed]} onPress={onReviews} accessibilityRole="button" accessibilityLabel={`Reviews of ${name}`}>
          <Ionicons name="star" size={14} color={styles.gold.color} />
          <Text style={styles.actionText}>{ratingLabel(barber.avgRating, barber.ratingCount)}</Text>
        </Pressable>
        {barber.group === 'onBreak' && status.canRemind && (
          <Pressable style={({ pressed }) => [styles.action, pressed && styles.pressed]} onPress={onRemind} disabled={reminding} accessibilityRole="button"
            accessibilityState={{ busy: !!reminding }} accessibilityLabel={`Remind me when ${name} is back`}>
            <Ionicons name="notifications-outline" size={16} color={styles.ink.color} />
            <Text style={styles.actionText}>{reminding ? 'Setting reminder…' : 'Remind me'}</Text>
          </Pressable>
        )}
        <Pressable style={({ pressed }) => [styles.heart, pressed && styles.pressed]} onPress={onSave} disabled={saving} accessibilityRole="button"
          accessibilityState={{ busy: !!saving }}
          accessibilityLabel={`${saved ? 'Remove from favourites' : 'Save to favourites'}: ${name}`}>
          {saving ? <ActivityIndicator size="small" color={styles.gold.color} />
            : <Ionicons name={saved ? 'heart' : 'heart-outline'} size={22} color={saved ? styles.saved.color : styles.ink.color} />}
        </Pressable>
      </View>
    </View>
  );
}

const makeStyles = ({ colors: c, typography: t, luxury, radius: r, spacing: p, minTouchSize }) => ({
  avatar: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: c.chrome },
  initials: { ...t.subheading, color: c.onChrome },
  photo: { position: 'absolute', top: 0, left: 0 },
  card: { ...luxury.panel, borderRadius: r.card, borderWidth: 1.5, borderColor: luxury.paper, backgroundColor: luxury.paper },
  cardChosen: { borderColor: luxury.gold, backgroundColor: c.card },
  top: { flexDirection: 'row' },
  person: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: p.md, padding: p.md },
  text: { flex: 1, gap: p.xs },
  name: { ...t.subheading, color: c.onCard },
  status: { ...t.caption, color: c.onCardMuted },
  statusBookable: { color: c.onSuccess, backgroundColor: c.success, alignSelf: 'flex-start',
    paddingHorizontal: p.sm, paddingVertical: 2, borderRadius: r.sm, overflow: 'hidden' },
  detail: { ...t.caption, color: c.onCardMuted },
  saved: { color: c.favourite },
  ink: { color: c.onCard },
  gold: { color: c.goldOnCard },
  pressed: { opacity: 0.62 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: p.md,
    borderTopWidth: 1, borderColor: c.cardDivider, marginLeft: p.lg, marginRight: p.xs },
  action: { flexDirection: 'row', alignItems: 'center', gap: p.xs, minHeight: minTouchSize, maxWidth: '100%' },
  actionText: { ...t.caption, color: c.onCard, flexShrink: 1 },
  heart: { width: minTouchSize, height: minTouchSize, marginLeft: 'auto', alignItems: 'center', justifyContent: 'center' },
});
