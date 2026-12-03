import { Asset } from 'expo-asset';
import { File, Paths } from 'expo-file-system';
import type { NotificationContentAttachmentIos } from 'expo-notifications';
import { Platform } from 'react-native';
import { inExpoGo } from './module';

let copies = 0;

/**
 * On an iPhone in Expo Go, Montra's logo as the picture beside the text: the
 * icon on the left is always the app that shows the notification (Expo Go
 * there), so this is where Montra's mark can appear. An installed build shows
 * Montra's own icon instead. iOS moves the file it is given into its own
 * store, so each notification gets a fresh copy. Without one, the
 * notification simply has no picture.
 */
export async function logoAttachments(): Promise<NotificationContentAttachmentIos[] | undefined> {
  if (Platform.OS !== 'ios' || !inExpoGo) return undefined;
  try {
    const [asset] = await Asset.loadAsync(require('../../assets/notification-large-icon.png'));
    if (!asset?.localUri) return undefined;
    const copy = new File(Paths.cache, `montra-logo-${Date.now()}-${copies++}.png`);
    await new File(asset.localUri).copy(copy);
    return [{ identifier: 'montra-logo', url: copy.uri, type: null, typeHint: 'public.png' }];
  } catch {
    return undefined;
  }
}
