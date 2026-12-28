import { themes } from './themes';

// Shared recipes for the fixed light screens. Stateful theme consumers use useThemedStyles.
const { colors: c, typography: type, spacing, radius, luxury, minTouchSize } = themes.light;
const center = { alignItems: 'center', justifyContent: 'center' };
const sheet = { backgroundColor: luxury.canvas, borderTopLeftRadius: 28, borderTopRightRadius: 28 };
const glass = { ...luxury.glass, borderWidth: 0 };

export const ui = {
  c, type, spacing, radius, minTouchSize, center, sheet, glass,
  canvas: { backgroundColor: luxury.canvas },
  hero: { ...glass, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 },
  card: { ...luxury.panel, backgroundColor: luxury.paper, borderRadius: radius.card },
  ticket: { ...luxury.raised, backgroundColor: c.card, borderWidth: 1, borderColor: luxury.gold, borderRadius: radius.card },
  field: { backgroundColor: luxury.paper, borderColor: c.cardDivider, borderWidth: 1, borderRadius: radius.md, minHeight: minTouchSize },
  action: { ...center, minHeight: minTouchSize, backgroundColor: c.action, borderRadius: radius.pill },
  actionText: { ...type.label, color: c.onAction, flexShrink: 1, textAlign: 'center' },
  iconButton: { ...center, minWidth: minTouchSize, minHeight: minTouchSize, borderRadius: radius.pill },
  muted: { ...type.caption, color: c.onCardMuted },
  label: { ...type.label, color: c.onCard },
  heading: { ...type.heading, color: c.onCard },
  kicker: { ...type.caption, color: c.goldOnCard, fontWeight: '700', letterSpacing: 1 },
  pressed: { opacity: 0.68 },
};

// Preserve disabled, selection and layout styles while adding immediate touch feedback.
export const touch = style => ({ pressed }) => [style, pressed && ui.pressed];
