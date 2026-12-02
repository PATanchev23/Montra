import { useColorScheme } from 'react-native';
import { palettes, type Palette } from './tokens';

export * from './tokens';

/** The palette for the system appearance; dark is a first-class mirror, not an invert. */
export function useColors(): Palette & { scheme: 'light' | 'dark' } {
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  return { ...palettes[scheme], scheme };
}
