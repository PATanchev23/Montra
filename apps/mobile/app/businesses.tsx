import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Icon } from '../src/components/Icon';
import { Press } from '../src/components/Pressable';
import { Text } from '../src/components/Text';
import { useT } from '../src/i18n';
import { openBusiness, useCurrent } from '../src/session';
import { radius, space, useColors } from '../src/theme';

/** Every business the account can open, with its role; picking one opens it everywhere. */
export default function Businesses() {
  const { me, membership } = useCurrent();
  const c = useColors();
  const t = useT();
  return (
    <ScrollView contentContainerStyle={styles.content} style={{ backgroundColor: c.surface }}>
      <Text variant="title" style={styles.title}>
        {t.businesses.title}
      </Text>
      {me.memberships.map((m) => {
        const current = m.business.id === membership.business.id;
        return (
          <Press
            key={m.business.id}
            haptic
            scaleTo={0.98}
            onPress={() => {
              if (!current) {
                openBusiness(m.business.id);
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
              }
              router.back();
            }}
            style={[styles.row, { backgroundColor: current ? c.sunken : 'transparent' }]}
            accessibilityState={{ selected: current }}
          >
            <View style={[styles.avatar, { backgroundColor: current ? c.accent : c.hover }]}>
              <Text variant="callout" weight="700" tone={current ? 'accentInk' : 'ink'}>
                {m.business.name.trim().charAt(0).toUpperCase()}
              </Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text variant="callout" weight="600" numberOfLines={1}>
                {m.business.name}
              </Text>
              <Text variant="footnote" tone="muted">
                {t.settings.roles[m.role]} · {m.business.currency}
              </Text>
            </View>
            {current && <Icon name="check" size={17} color={c.ink} weight="semibold" />}
          </Press>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, gap: space.xs, paddingTop: space.xl },
  title: { paddingHorizontal: space.sm, paddingBottom: space.md },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 60,
    paddingHorizontal: space.sm,
    borderRadius: radius.field,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
