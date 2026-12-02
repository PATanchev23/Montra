import { useState } from 'react';
import { Linking, RefreshControl, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WEB_URL } from '../src/api/client';
import { LogoMark } from '../src/components/Logo';
import { Press } from '../src/components/Pressable';
import { Text } from '../src/components/Text';
import { useT } from '../src/i18n';
import { reloadProfile, signOut } from '../src/session';
import { radius, space, useColors } from '../src/theme';

/** Signed in, but no business yet: setup (or an invitation) happens on the web. */
export default function NoBusiness() {
  const c = useColors();
  const t = useT();
  const insets = useSafeAreaInsets();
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
        {t.noBusiness.body}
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
    minHeight: 52,
    borderRadius: radius.field,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: space.lg,
  },
  link: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
