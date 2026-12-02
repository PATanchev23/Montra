import Constants from 'expo-constants';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, View } from 'react-native';
import { WEB_URL } from '../../../src/api/client';
import { Icon, type IconName } from '../../../src/components/Icon';
import { Press } from '../../../src/components/Pressable';
import { Segmented } from '../../../src/components/Segmented';
import { Text } from '../../../src/components/Text';
import { setLanguage, useLanguage, useT } from '../../../src/i18n';
import { signOut, useCurrent } from '../../../src/session';
import { radius, space, useColors } from '../../../src/theme';

/** Account, the open business, language and leaving, as a grouped list. */
export default function Settings() {
  const { me, membership } = useCurrent();
  const c = useColors();
  const t = useT();
  const language = useLanguage();
  const many = me.memberships.length > 1;

  const confirmSignOut = () =>
    Alert.alert(t.settings.signOutTitle, undefined, [
      { text: t.common.cancel, style: 'cancel' },
      { text: t.settings.signOut, style: 'destructive', onPress: () => signOut() },
    ]);

  return (
    <ScrollView
      style={{ backgroundColor: c.canvas }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}
    >
      <Group title={t.settings.account}>
        <View style={styles.row}>
          <View style={[styles.avatar, { backgroundColor: c.hover }]}>
            <Text variant="headline">{me.user.name.trim().charAt(0).toUpperCase()}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text variant="callout" weight="600" numberOfLines={1}>
              {me.user.name}
            </Text>
            <Text variant="footnote" tone="muted" numberOfLines={1}>
              {me.user.email}
            </Text>
          </View>
        </View>
      </Group>

      <Group title={t.settings.business}>
        <Row
          icon="business"
          title={membership.business.name}
          detail={t.settings.roles[membership.role]}
          onPress={many ? () => router.push('/businesses') : undefined}
          actionLabel={many ? t.settings.switchBusiness : undefined}
        />
      </Group>

      <Group title={t.settings.language}>
        <View style={[styles.row, { paddingVertical: space.md }]}>
          <Segmented
            style={{ flex: 1 }}
            values={['English', 'Български']}
            selected={language === 'bg' ? 1 : 0}
            onChange={(i) => setLanguage(i === 1 ? 'bg' : 'en')}
          />
        </View>
      </Group>

      <Group footer={t.settings.webBody}>
        <Row
          icon="globe"
          title={t.settings.web}
          onPress={() => Linking.openURL(WEB_URL)}
          external
        />
      </Group>

      <Group>
        <Row icon="signOut" title={t.settings.signOut} destructive onPress={confirmSignOut} />
      </Group>

      <Text variant="footnote" tone="muted" align="center" numeric>
        {t.settings.version(Constants.expoConfig?.version ?? '0.1.0')}
      </Text>
    </ScrollView>
  );
}

function Group({
  title,
  footer,
  children,
}: {
  title?: string;
  footer?: string;
  children: ReactNode;
}) {
  const c = useColors();
  return (
    <View style={styles.group}>
      {title && (
        <Text variant="footnote" tone="muted" style={styles.groupTitle}>
          {title}
        </Text>
      )}
      <View style={[styles.groupBody, { backgroundColor: c.surface }]}>{children}</View>
      {footer && (
        <Text variant="footnote" tone="muted" style={styles.groupTitle}>
          {footer}
        </Text>
      )}
    </View>
  );
}

function Row({
  icon,
  title,
  detail,
  onPress,
  destructive,
  external,
  actionLabel,
}: {
  icon: IconName;
  title: string;
  detail?: string;
  onPress?: () => void;
  destructive?: boolean;
  external?: boolean;
  actionLabel?: string;
}) {
  const c = useColors();
  const body = (
    <>
      <Icon name={icon} size={18} color={destructive ? c.negative : c.ink2} />
      <Text
        variant="callout"
        tone={destructive ? 'negative' : 'ink'}
        numberOfLines={1}
        style={{ flex: 1 }}
      >
        {title}
      </Text>
      {detail && (
        <Text variant="subhead" tone="muted">
          {detail}
        </Text>
      )}
      {onPress && !destructive && (
        <Icon
          name={external ? 'globe' : 'chevronRight'}
          size={13}
          color={c.muted}
          weight="semibold"
        />
      )}
    </>
  );
  return onPress ? (
    <Press
      scaleTo={0.99}
      onPress={onPress}
      style={styles.row}
      accessibilityRole={external ? 'link' : 'button'}
      accessibilityHint={actionLabel}
    >
      {body}
    </Press>
  ) : (
    <View style={styles.row}>{body}</View>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.lg, paddingBottom: 120, gap: space.xl, paddingTop: space.sm },
  group: { gap: 6 },
  groupTitle: { paddingHorizontal: space.lg },
  groupBody: { borderRadius: radius.panel, overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    minHeight: 52,
    paddingVertical: 8,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
