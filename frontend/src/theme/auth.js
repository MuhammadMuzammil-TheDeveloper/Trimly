import { themes } from './themes';

const { colors, luxury } = themes.light;

export const authColors = {
  background: luxury.canvas,
  dark: colors.chrome,
  darkSecondary: '#25211D',
  gold: '#E5C583',
  goldDark: colors.goldOnCard,
  white: luxury.paper,
  text: colors.onCard,
  textSecondary: colors.onCardMuted,
  muted: '#756D64',
  border: colors.cardDivider,
  error: colors.onError,
  successBg: colors.success,
  success: colors.onSuccess,
};
