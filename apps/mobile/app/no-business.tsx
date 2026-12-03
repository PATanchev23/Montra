import { useState } from 'react';
import { Linking, RefreshControl, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WEB_URL } from '../src/api/client';
import { LogoMark } from '../src/components/Logo';
import { Press } from '../src/components/Pressable';
import { Text } from '../src/components/Text';
import { useT } from '../src/i18n';
import { reloadProfile, signOut, useSession } from '../src/session';
import { radius, space, touch, useColors } from '../src/theme';

/** Signed in, but no business yet: setup (or an invitation) happens on the web. */
export default function NoBusiness() {
  const c = useColors();
  const t = useT();
  const insets = useSafeAreaInsets();
  const session = useSession();
  const accountant = session.status === 'signedIn' && session.me.user.accountType === 'ACCOUNTANT';
  const [refreshing, setRefreshing] = useState(false);
  return (
    <ScrollView
      style={{ backgroundColor: c.canvas }}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 64 }]}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={c.muted}
          onRefresh={async () => {
            setRefreshing(true);
            await reloadProfile().catch(() => {});
            setRefreshing(false);
          }}
        />
      }
    >
      <LogoMark size={40} />
      <Text variant="largeTitle">{t.noBusiness.title}</Text>
      <Text variant="body" tone="ink2">
        {accountant ? t.noBusiness.bodyAccountant : t.noBusiness.body}
      </Text>
      <Press
        onPress={() => Linking.openURL(WEB_URL)}
        style={[styles.primary, { backgroundColor: c.accent }]}
        accessibilityRole="link"
      >
        <Text variant="headline" tone="accentInk">
          {t.noBusiness.open}
        </Text>
      </Press>
      <Press onPress={() => signOut()} style={styles.link}>
        <Text variant="subhead" tone="ink2">
          {t.settings.signOut}
        </Text>
      </Press>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, paddingHorizontal: space.xl, gap: space.lg },
  primary: {
    minHeight: 54,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: space.lg,
  },
  link: { minHeight: touch, alignItems: 'center', justifyContent: 'center' },
});
