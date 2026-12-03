import { useColorScheme } from 'react-native';
import { useAppearance } from './appearance';
import { palettes, type Palette } from './tokens';

export * from './tokens';
export {
  restoreAppearance,
  setAppearance,
  useAppearance,
  type AppearanceChoice,
} from './appearance';

/** The website's palette, light or its dark mirror: the reader's choice, or the phone's. */
export function useColors(): Palette & { scheme: 'light' | 'dark' } {
  const choice = useAppearance();
  const phone = useColorScheme() === 'dark' ? 'dark' : 'light';
  const scheme = choice === 'system' ? phone : choice;
  return { ...palettes[scheme], scheme };
}
