import * as Haptics from 'expo-haptics';
import { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import Animated, { FadeIn, FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { errorText, WEB_URL } from '../src/api/client';
import { LogoMark } from '../src/components/Logo';
import { Press } from '../src/components/Pressable';
import { Segmented } from '../src/components/Segmented';
import { Text } from '../src/components/Text';
import { setLanguage, useLanguage, useT } from '../src/i18n';
import { signIn } from '../src/session';
import { radius, space, type, useColors } from '../src/theme';

/** Sign in with the same account as the web app; creating one and resetting a password happen there. */
export default function SignIn() {
  const c = useColors();
  const t = useT();
  const language = useLanguage();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const submit = async () => {
    if (!email.trim() || !password) {
      setError(t.signIn.missing);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signIn(email.trim(), password);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (e) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      setError(errorText(e));
      setBusy(false);
    }
  };

  const field = [
    type.body,
    styles.input,
    { color: c.ink, borderColor: c.lineStrong, backgroundColor: c.raised },
  ];

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1, backgroundColor: c.canvas }}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 56, paddingBottom: insets.bottom + space.xl },
        ]}
      >
        <Animated.View entering={reduced ? undefined : FadeIn.duration(400)} style={styles.brand}>
          <LogoMark size={40} />
          <Text variant="largeTitle">{t.signIn.title}</Text>
          <Text variant="body" tone="muted">
            {t.signIn.lead}
          </Text>
        </Animated.View>

        <Animated.View
          entering={reduced ? undefined : FadeInDown.duration(380).delay(80)}
          style={styles.form}
        >
          <View style={{ gap: 6 }}>
            <Text variant="footnote" tone="muted">
              {t.signIn.email}
            </Text>
            <TextInput
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              textContentType="username"
              returnKeyType="next"
              onSubmitEditing={() => passwordRef.current?.focus()}
              style={field}
              accessibilityLabel={t.signIn.email}
            />
          </View>
          <View style={{ gap: 6 }}>
            <Text variant="footnote" tone="muted">
              {t.signIn.password}
            </Text>
            <TextInput
              ref={passwordRef}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoComplete="current-password"
              textContentType="password"
              returnKeyType="go"
              onSubmitEditing={submit}
              style={field}
              accessibilityLabel={t.signIn.password}
            />
          </View>
          {error && (
            <View
              style={[styles.notice, { backgroundColor: c.negativeSoft }]}
              accessibilityRole="alert"
            >
              <Text variant="footnote" tone="negative" weight="500">
                {error}
              </Text>
            </View>
          )}
          <Press
            onPress={submit}
            disabled={busy}
            style={[styles.primary, { backgroundColor: c.accent, opacity: busy ? 0.6 : 1 }]}
          >
            <Text variant="headline" tone="accentInk">
              {busy ? t.signIn.submitting : t.signIn.submit}
            </Text>
          </Press>
          <Press
            onPress={() => Linking.openURL(`${WEB_URL}/forgot-password`)}
            style={styles.link}
            accessibilityRole="link"
          >
            <Text variant="subhead" tone="ink2">
              {t.signIn.forgot}
            </Text>
          </Press>
        </Animated.View>

        <View style={styles.footer}>
          <Press
            onPress={() => Linking.openURL(`${WEB_URL}/register`)}
            style={styles.link}
            accessibilityRole="link"
          >
            <Text variant="subhead" tone="ink2" align="center">
              {t.signIn.create}
            </Text>
          </Press>
          <Segmented
            style={{ alignSelf: 'center', width: 220 }}
            values={['English', 'Български']}
            selected={language === 'bg' ? 1 : 0}
            onChange={(i) => setLanguage(i === 1 ? 'bg' : 'en')}
          />
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, paddingHorizontal: space.xl, gap: space.xxl },
  brand: { gap: space.sm },
  form: { gap: space.lg },
  input: {
    minHeight: 50,
    borderRadius: radius.field,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space.md,
  },
  notice: { borderRadius: radius.control, padding: space.md },
  primary: {
    minHeight: 52,
    borderRadius: radius.field,
    alignItems: 'center',
    justifyContent: 'center',
  },
  link: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  footer: { marginTop: 'auto', gap: space.md },
});
