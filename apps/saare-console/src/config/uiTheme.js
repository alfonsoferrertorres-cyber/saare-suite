// saare-console/src/config/uiTheme.js

export const UI_THEME = Object.freeze({
  // Superficies y contenedores
  cardBg: '#FFFFFF',
  softBg: '#F8FAFC',
  codeBg: '#F1F5F9',
  mutedBg: '#E2E8F0',
  mutedBarBg: '#E2E8F0',
  overlayBg: 'rgba(15, 23, 42, 0.4)',

  // Bordes
  border: '#E2E8F0',
  borderStrong: '#CBD5E1',

  // Tipografía
  textPrimary: '#0F172A',
  textSecondary: '#475569',
  textMuted: '#64748B',

  // Botones
  primaryBtnBg: '#334155',
  primaryBtnText: '#FFFFFF',
  secondaryBtnBg: '#FFFFFF',
  secondaryBtnText: '#1E293B',

  // Tokens semánticos
  teal: '#0F766E',
  tealBg: '#CCFBF1',
  tealSoftBg: '#F0FDFA',
  tealBorder: '#99F6E4',

  green: '#15803D',
  greenDark: '#14532D',
  greenBg: '#DCFCE7',
  greenBorder: '#86EFAC',

  blue: '#1D4ED8',
  blueBg: '#DBEAFE',
  blueBorder: '#93C5FD',

  amber: '#B45309',
  amberBg: '#FEF3C7',
  amberBorder: '#FCD34D',

  red: '#B91C1C',
  redDark: '#7F1D1D',
  redBg: '#FEE2E2',
  redSoftBg: '#FEF2F2',
  redBorder: '#FCA5A5'
});

export const STATUS_TONES = Object.freeze({
  neutral: Object.freeze({
    bg: UI_THEME.softBg,
    color: UI_THEME.textSecondary,
    border: UI_THEME.border
  }),
  teal: Object.freeze({
    bg: UI_THEME.tealBg,
    color: UI_THEME.teal,
    border: UI_THEME.tealBorder
  }),
  green: Object.freeze({
    bg: UI_THEME.greenBg,
    color: UI_THEME.green,
    border: UI_THEME.greenBorder
  }),
  blue: Object.freeze({
    bg: UI_THEME.blueBg,
    color: UI_THEME.blue,
    border: UI_THEME.blueBorder
  }),
  amber: Object.freeze({
    bg: UI_THEME.amberBg,
    color: UI_THEME.amber,
    border: UI_THEME.amberBorder
  }),
  red: Object.freeze({
    bg: UI_THEME.redBg,
    color: UI_THEME.red,
    border: UI_THEME.redBorder
  })
});

export default UI_THEME;