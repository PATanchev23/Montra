import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Alert, Linking, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { WEB_URL } from '../src/api/client';
import { Icon, type IconName } from '../src/components/Icon';
import { Press } from '../src/components/Pressable';
import { Segmented } from '../src/components/Segmented';
import { Text } from '../src/components/Text';
import { setLanguage, useLanguage, useT } from '../src/i18n';
import {
  pushAvailable,
  remotePush,
  sendTestNotification,
  turnOffPush,
  turnOnPush,
  usePush,
} from '../src/notifications';
import { signOut, useCurrent } from '../src/session';
import {
  radius,
  setAppearance,
  space,
  useAppearance,
  useColors,
  type AppearanceChoice,
} from '../src/theme';

const APPEARANCES: AppearanceChoice[] = ['light', 'dark', 'system'];

/** Account, the open business, notifications, language, appearance and leaving, as a grouped list. */
export default function Settings() {
  const { me, membership } = useCurrent();
  const c = useColors();
  const t = useT();
  const language = useLanguage();
  const appearance = useAppearance();
  const many = me.memberships.length > 1;
  const push = usePush();
  const [pushBusy, setPushBusy] = useState(false);
  const [pushNote, setPushNote] = useState<'denied' | 'failed' | null>(null);
  const pushOn = push === 'on' || pushBusy;

  const togglePush = async (on: boolean) => {
    setPushNote(null);
    if (!on) return turnOffPush();
    setPushBusy(true);
    const result = await turnOnPush(me.memberships.map((m) => m.business));
    setPushBusy(false);
    if (result === 'denied' || result === 'failed') setPushNote(result);
  };
  const pushFooter =
    pushNote === 'denied'
      ? t.settings.pushDenied
      : pushNote === 'failed'
        ? t.settings.pushFailed
        : remotePush
          ? t.settings.pushBody
          : t.settings.pushLocalBody;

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
      <View style={styles.profile}>
        <View style={[styles.avatar, { backgroundColor: c.hover }]}>
          <Text variant="figure" style={{ color: c.ink }}>
            {me.user.name.trim().charAt(0).toUpperCase()}
          </Text>
        </View>
        <Text variant="title" align="center">
          {me.user.name}
        </Text>
        <Text variant="subhead" tone="muted" align="center">
          {me.user.email}
        </Text>
      </View>

      <Group title={t.settings.business}>
        <Row
          icon="business"
          title={membership.business.name}
          detail={t.settings.roles[membership.role]}
          onPress={many ? () => router.push('/businesses') : undefined}
          actionLabel={many ? t.home.switchBusiness : undefined}
        />
      </Group>

      {pushAvailable && (
        <Group title={t.settings.notifications} footer={pushFooter}>
          <Row
            icon="bell"
            title={t.settings.push}
            accessory={
              // The website's switch: ink when on, grey when off.
              <Switch
                value={pushOn}
                onValueChange={togglePush}
                disabled={pushBusy}
                trackColor={{ false: c.lineStrong, true: c.accent }}
                ios_backgroundColor={c.lineStrong}
                thumbColor={pushOn ? c.accentInk : c.muted}
                accessibilityLabel={t.settings.push}
              />
            }
          />
          {__DEV__ && push === 'on' && (
            <Row
              icon="bell"
              title={t.settings.testNotification}
              plain
              onPress={sendTestNotification}
            />
          )}
          {pushNote === 'denied' && (
            <Row
              icon="settings"
              title={t.settings.phoneSettings}
              onPress={() => Linking.openSettings()}
            />
          )}
        </Group>
      )}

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

      <Group title={t.settings.appearance}>
        <View style={[styles.row, { paddingVertical: space.md }]}>
          <Segmented
            style={{ flex: 1 }}
            values={APPEARANCES.map((a) => t.settings[a])}
            selected={APPEARANCES.indexOf(appearance)}
            onChange={(i) => setAppearance(APPEARANCES[i]!)}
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
        <Row icon="signOut" title={t.settings.signOut} plain onPress={confirmSignOut} />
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
  plain,
  external,
  actionLabel,
  accessory,
}: {
  icon: IconName;
  title: string;
  detail?: string;
  onPress?: () => void;
  /** An action that happens here, so it points nowhere. */
  plain?: boolean;
  external?: boolean;
  actionLabel?: string;
  /** A control at the end of the row, such as a switch. */
  accessory?: ReactNode;
}) {
  const c = useColors();
  const body = (
    <>
      <View style={[styles.iconTile, { backgroundColor: c.hover }]}>
        <Icon name={icon} size={16} color={c.ink} weight="semibold" />
      </View>
      <Text variant="callout" numberOfLines={1} style={{ flex: 1 }}>
        {title}
      </Text>
      {detail && (
        <Text variant="subhead" tone="muted">
          {detail}
        </Text>
      )}
      {accessory}
      {onPress && !plain && (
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
  profile: { alignItems: 'center', gap: 2, paddingVertical: space.sm },
  group: { gap: 6 },
  groupTitle: { paddingHorizontal: space.lg },
  groupBody: { borderRadius: radius.panel, overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    minHeight: 60,
    paddingVertical: 10,
  },
  iconTile: {
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: radius.pill,
    marginBottom: space.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
