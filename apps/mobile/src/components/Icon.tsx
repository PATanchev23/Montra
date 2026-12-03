import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { Platform } from 'react-native';

/**
 * One icon vocabulary, drawn by each platform's own set: SF Symbols on iOS,
 * Material Symbols on Android. Names are Montra's, mapped per platform.
 */
const glyphs = {
  search: { sf: 'magnifyingglass', md: 'search' },
  outlook: { sf: 'chart.line.uptrend.xyaxis', md: 'show-chart' },
  budgets: { sf: 'chart.bar', md: 'bar-chart' },
  moneyIn: { sf: 'arrow.down.left', md: 'south-west' },
  moneyOut: { sf: 'arrow.up.right', md: 'north-east' },
  chevronRight: { sf: 'chevron.right', md: 'chevron-right' },
  chevronDown: { sf: 'chevron.down', md: 'expand-more' },
  warning: { sf: 'exclamationmark.triangle', md: 'warning-amber' },
  list: { sf: 'list.bullet', md: 'format-list-bulleted' },
  globe: { sf: 'safari', md: 'open-in-browser' },
  signOut: { sf: 'rectangle.portrait.and.arrow.right', md: 'logout' },
  check: { sf: 'checkmark', md: 'check' },
  business: { sf: 'building.2', md: 'storefront' },
  empty: { sf: 'tray', md: 'inbox' },
  offline: { sf: 'wifi.exclamationmark', md: 'wifi-off' },
  bell: { sf: 'bell', md: 'notifications-none' },
  settings: { sf: 'gear', md: 'settings' },
  compose: { sf: 'square.and.pencil', md: 'edit' },
  send: { sf: 'arrow.up', md: 'arrow-upward' },
  stop: { sf: 'stop.fill', md: 'stop' },
  plus: { sf: 'plus', md: 'add' },
  close: { sf: 'xmark', md: 'close' },
  receipt: { sf: 'doc.text.viewfinder', md: 'document-scanner' },
  camera: { sf: 'camera', md: 'photo-camera' },
  photo: { sf: 'photo', md: 'photo-library' },
} as const;

export type IconName = keyof typeof glyphs;

export function Icon({
  name,
  ...rest
}: {
  name: IconName;
  size?: number;
  color: string;
  weight?: SymbolViewProps['weight'];
}) {
  return <Glyph glyph={glyphs[name]} {...rest} />;
}

/** Any symbol pair, such as a category's: SF Symbol on iOS, Material on Android. */
export function Glyph({
  glyph,
  size = 18,
  color,
  weight = 'medium',
}: {
  glyph: { sf: string; md: string };
  size?: number;
  color: string;
  weight?: SymbolViewProps['weight'];
}) {
  const fallback = (
    <MaterialIcons
      name={glyph.md as React.ComponentProps<typeof MaterialIcons>['name']}
      size={size}
      color={color}
    />
  );
  if (Platform.OS !== 'ios') return fallback;
  return (
    <SymbolView
      name={glyph.sf as SymbolViewProps['name']}
      size={size}
      tintColor={color}
      weight={weight}
      fallback={fallback}
      style={{ width: size, height: size }}
    />
  );
}
