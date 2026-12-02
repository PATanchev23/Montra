import { Platform, type TextStyle } from 'react-native';

/*
 * Montra's quiet ledger on the phone: the web app's neutrals (apps/web
 * src/styles/index.css), light and its neutral dark mirror. Green and red
 * only ever mean money in and money out; everything else is ink and greys.
 */

export const palettes = {
  light: {
    canvas: '#f5f5f7',
    surface: '#ffffff',
    raised: '#ffffff',
    sunken: '#f2f2f4',
    hover: '#ececef',
    line: '#e5e5e8',
    lineSoft: '#efeff1',
    lineStrong: '#d2d2d7',
    ink: '#1d1d1f',
    ink2: '#424245',
    muted: '#67676c',
    faint: '#a1a1a6',
    accent: '#1d1d1f',
    accentInk: '#ffffff',
    positive: '#17794b',
    positiveSoft: '#e7f3ec',
    negative: '#c2352b',
    negativeSoft: '#fbeceb',
    warning: '#8a5a00',
    warningSoft: '#f6eedc',
    chart: '#2c2c2e',
    chartTrack: '#ececef',
    chart2: '#8e8e93',
    scrim: 'rgba(29,29,31,0.32)',
    shadow: '#1d1d1f',
  },
  dark: {
    canvas: '#0b0b0c',
    surface: '#161618',
    raised: '#1f1f21',
    sunken: '#111113',
    hover: '#262628',
    line: '#262628',
    lineSoft: '#1c1c1e',
    lineStrong: '#3a3a3c',
    ink: '#f5f5f7',
    ink2: '#c7c7cc',
    muted: '#98989d',
    faint: '#5a5a5e',
    accent: '#f5f5f7',
    accentInk: '#1d1d1f',
    positive: '#5cc08b',
    positiveSoft: '#15261d',
    negative: '#f08a7e',
    negativeSoft: '#2b1917',
    warning: '#d9a94e',
    warningSoft: '#2a2416',
    chart: '#ededf0',
    chartTrack: '#2a2a2d',
    chart2: '#8e8e93',
    scrim: 'rgba(0,0,0,0.64)',
    shadow: '#000000',
  },
} as const;

export type Palette = { [K in keyof typeof palettes.light]: string };

/** Geist for figures and titles (Montra's voice); the platform face for reading text. */
export const fonts = {
  figure: 'Geist_600SemiBold',
  figureMedium: 'Geist_500Medium',
};

/** Money, dates and counts never jitter: tabular lining figures everywhere. */
export const tabular: TextStyle = { fontVariant: ['tabular-nums', 'lining-nums'] };

/**
 * The type scale, after the platform's text styles (iOS Large Title to
 * Caption; Material's roles map onto the same steps). Sizes follow the
 * reader's system text size: Text scales unless a style opts out.
 */
export const type = {
  balance: { fontFamily: fonts.figure, fontSize: 44, lineHeight: 52, letterSpacing: -1.5 },
  largeTitle: { fontFamily: fonts.figure, fontSize: 34, lineHeight: 41, letterSpacing: -0.9 },
  figure: { fontFamily: fonts.figure, fontSize: 28, lineHeight: 34, letterSpacing: -0.6 },
  title: { fontFamily: fonts.figure, fontSize: 20, lineHeight: 25, letterSpacing: -0.35 },
  headline: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  body: { fontSize: 17, lineHeight: 22 },
  callout: { fontSize: 16, lineHeight: 21 },
  subhead: { fontSize: 15, lineHeight: 20 },
  footnote: { fontSize: 13, lineHeight: 18 },
  caption: { fontSize: 12, lineHeight: 16 },
} satisfies Record<string, TextStyle>;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28 } as const;

export const radius = { control: 10, field: 12, panel: 16, sheet: 26, pill: 999 } as const;

/** iOS asks 44pt, Android 48dp: the larger floor on both. */
export const touch = Platform.select({ ios: 44, default: 48 });

/** Motion: short, eased out, settled by springs; crossfades when Reduce Motion is on. */
export const motion = {
  quick: 180,
  base: 260,
  spring: { damping: 22, stiffness: 220, mass: 0.9 },
} as const;
