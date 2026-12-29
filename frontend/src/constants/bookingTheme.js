import Colors from './Colors';
import { themes } from '../theme/themes';

// The booking journey: salon, services, barber, time, review, payment and confirmation.
// Light and warm: cream page, white cards, brand gold for the main actions.
const { spacing: p, radius: r, typography: t, minTouchSize, colors: tones, luxury } = themes.light;

const c = {
  background: Colors.cream,
  surface: Colors.surface,
  raised: Colors.goldTint,
  border: Colors.goldLine,
  text: Colors.text,
  muted: Colors.textSecondary,
  gold: Colors.secondary,
  goldSoft: Colors.goldDeep,
  // Buttons and chosen dates or times are brand gold with ink writing.
  fill: Colors.secondary,
  onGold: Colors.primary,
  onPhoto: tones.onPhoto,
  danger: tones.danger,
  success: tones.success, onSuccess: tones.onSuccess,
  warning: tones.warning, onWarning: tones.onWarning,
  error: tones.error, onError: tones.onError,
  scrim: tones.photoShade,
};

const center = { alignItems: 'center', justifyContent: 'center' };

export const bk = {
  c, spacing: p, radius: r, type: t, minTouchSize,
  screen: { flex: 1, backgroundColor: c.background },
  content: { padding: p.lg, paddingBottom: p.xxl, gap: p.md },
  card: { ...luxury.panel, backgroundColor: c.surface, borderRadius: r.md, borderWidth: 1, borderColor: c.border },
  chosen: { borderColor: c.gold, borderWidth: 2, backgroundColor: c.raised },
  title: { ...t.heading, color: c.text },
  heading: { ...t.subheading, color: c.text },
  label: { ...t.label, color: c.text },
  body: { ...t.body, color: c.muted },
  muted: { ...t.caption, color: c.muted },
  price: { ...t.label, color: c.goldSoft },
  link: { ...t.label, color: c.goldSoft },
  linkRow: { minHeight: minTouchSize, flexDirection: 'row', alignItems: 'center', gap: p.sm },
  field: { backgroundColor: c.surface, borderColor: c.border, borderWidth: 1, borderRadius: r.md, minHeight: minTouchSize },
  footer: { paddingHorizontal: p.lg, paddingTop: p.md, paddingBottom: p.md, gap: p.md,
    backgroundColor: c.surface, borderTopWidth: 1, borderColor: c.border },
  primary: { ...center, flexDirection: 'row', gap: p.sm, minHeight: 52, paddingHorizontal: p.lg, paddingVertical: p.md,
    borderRadius: r.pill, backgroundColor: c.fill },
  primaryText: { ...t.label, fontWeight: '700', color: c.onGold, textAlign: 'center', flexShrink: 1 },
  off: { opacity: 0.4 },
  pressed: { opacity: 0.68 },
};

export const press = style => ({ pressed }) => [style, pressed && bk.pressed];
