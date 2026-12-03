import Svg, { Path } from 'react-native-svg';
import { useColors } from '../theme';

/** Montra's mark, the same path as the web app's logo (apps/web/src/components/Logo.tsx). */
const MARK_PATH =
  'M19.58 0.25A0.7 0.7 0 0 1 20.42 0.25L36.24 11.94A0.7 0.7 0 0 1 36.24 13.06L26.85 20L36.24 26.94A0.7 0.7 0 0 1 36.24 28.06L20.42 39.75A0.7 0.7 0 0 1 19.58 39.75L3.76 28.06A0.7 0.7 0 0 1 3.76 26.94L13.15 20L3.76 13.06A0.7 0.7 0 0 1 3.76 11.94Z' +
  'M20 15.94L25.5 20L20 24.06L14.5 20Z';

export function LogoMark({ size = 32, color }: { size?: number; color?: string }) {
  const c = useColors();
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      accessibilityElementsHidden
      importantForAccessibility="no"
    >
      <Path d={MARK_PATH} fill={color ?? c.ink} fillRule="evenodd" />
    </Svg>
  );
}
