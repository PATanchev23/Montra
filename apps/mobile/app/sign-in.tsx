import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  useReducedMotion,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { errorText, WEB_URL } from '../src/api/client';
import { DotField } from '../src/components/DotField';
import { Icon } from '../src/components/Icon';
import { LogoMark } from '../src/components/Logo';
import { Press } from '../src/components/Pressable';
import { Segmented } from '../src/components/Segmented';
import { Text } from '../src/components/Text';
import { setLanguage, useLanguage, useT } from '../src/i18n';
import { register, signIn } from '../src/session';
import { radius, space, touch, type, useColors, type Palette } from '../src/theme';

type Mode = 'signIn' | 'create';
type AccountType = 'BUSINESS' | 'ACCOUNTANT';

/** A business finding its feet: some months behind, then the outlook. Decoration, so no figures. */
const SHAPE = [0.3, 0.37, 0.35, 0.46, 0.55, 0.53, 0.66, 0.72, 0.64, 0.6, 0.68, 0.8, 0.94];

/*
 * Sign in and create an account on one continuous graphite surface: Montra's
 * horizon runs edge to edge across the top (the past solid, the outlook dotted),
 * and the form sits beneath it within the thumb's reach. The band absorbs any
 * spare height, so no screen size leaves an empty stretch.
 */
export default function Auth() {
  const t = useT();
  const language = useLanguage();
  const insets = useSafeAreaInsets();
  const c = useColors();
  const styles = sheet(c);
  const reduced = useReducedMotion();
  const [mode, setMode] = useState<Mode>('signIn');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [accountType, setAccountType] = useState<AccountType>('BUSINESS');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [focused, setFocused] = useState<'name' | 'email' | 'password' | null>(null);
  const emailRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const creating = mode === 'create';
  const layout = reduced ? undefined : LinearTransition.duration(260);

  // Android's live region speaks on its own; VoiceOver needs telling.
  useEffect(() => {
    if (error && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(error);
  }, [error]);

  const submit = async () => {
    const problem =
      creating && !name.trim()
        ? t.auth.needName
        : !email.trim()
          ? t.auth.needEmail
          : !password
            ? t.auth.needPassword
            : creating && password.length < 10
              ? t.auth.shortPassword
              : null;
    if (problem) {
      setError(problem);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (creating) {
        await register({ name: name.trim(), email: email.trim(), password, accountType, language });
      } else {
        await signIn(email.trim(), password);
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (e) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      setError(errorText(e));
      setBusy(false);
    }
  };

  // A box for each field, apart from the others; its outline turns ink while it is typed in.
  const field = (key: 'name' | 'email' | 'password') => ({
    style: [type.body, styles.input, focused === key && styles.inputFocused],
    onFocus: () => setFocused(key),
    onBlur: () => setFocused((f) => (f === key ? null : f)),
  });

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.screen}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        bounces={false}
        contentContainerStyle={[styles.page, { paddingBottom: insets.bottom + space.lg }]}
      >
        <View style={[styles.band, { paddingTop: insets.top + space.md }]}>
          <View style={styles.brand}>
            <LogoMark size={30} color={c.ink} />
            <Text variant="title" style={styles.ink}>
              Montra
            </Text>
          </View>
          <View style={styles.horizon}>
            <DotField values={SHAPE} ridge="fill" today={7} />
          </View>
        </View>

        <Animated.View layout={layout} style={styles.form}>
          <Text variant="largeTitle" style={styles.ink}>
            {t.auth.tagline}
          </Text>

          <Segmented
            values={[t.auth.signIn, t.auth.createAccount]}
            selected={creating ? 1 : 0}
            onChange={(i) => {
              setMode(i === 1 ? 'create' : 'signIn');
              setError(null);
            }}
          />

          <Animated.View layout={layout} style={styles.group}>
            {creating && (
              <Animated.View
                entering={reduced ? undefined : FadeIn.duration(220)}
                exiting={reduced ? undefined : FadeOut.duration(140)}
              >
                <TextInput
                  value={name}
                  onChangeText={setName}
                  placeholder={t.auth.name}
                  placeholderTextColor={c.muted}
                  autoComplete="name"
                  textContentType="name"
                  returnKeyType="next"
                  onSubmitEditing={() => emailRef.current?.focus()}
                  {...field('name')}
                  accessibilityLabel={t.auth.name}
                />
              </Animated.View>
            )}
            <TextInput
              ref={emailRef}
              value={email}
              onChangeText={setEmail}
              placeholder={t.auth.email}
              placeholderTextColor={c.muted}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              textContentType={creating ? 'emailAddress' : 'username'}
              returnKeyType="next"
              onSubmitEditing={() => passwordRef.current?.focus()}
              {...field('email')}
              accessibilityLabel={t.auth.email}
            />
            <TextInput
              ref={passwordRef}
              value={password}
              onChangeText={setPassword}
              placeholder={t.auth.password}
              placeholderTextColor={c.muted}
              secureTextEntry
              autoComplete={creating ? 'new-password' : 'current-password'}
              textContentType={creating ? 'newPassword' : 'password'}
              returnKeyType="go"
              onSubmitEditing={submit}
              {...field('password')}
              accessibilityLabel={t.auth.password}
              accessibilityHint={creating ? t.auth.passwordHint : undefined}
            />
          </Animated.View>

          {creating && (
            <Text variant="footnote" style={[styles.muted, styles.hint]}>
              {t.auth.passwordHint}
            </Text>
          )}

          {creating && (
            <Animated.View
              entering={reduced ? undefined : FadeIn.duration(220)}
              exiting={reduced ? undefined : FadeOut.duration(140)}
              style={styles.types}
            >
              {(['BUSINESS', 'ACCOUNTANT'] as const).map((kind) => {
                const on = accountType === kind;
                return (
                  <Press
                    key={kind}
                    haptic
                    onPress={() => setAccountType(kind)}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    style={[styles.type, on && styles.typeOn]}
                  >
                    {on && <Icon name="check" size={16} color={c.ink} weight="semibold" />}
                    <Text
                      variant="subhead"
                      weight="500"
                      align="center"
                      style={[styles.ink, { flexShrink: 1 }]}
                    >
                      {kind === 'BUSINESS' ? t.auth.business : t.auth.accountant}
                    </Text>
                  </Press>
                );
              })}
            </Animated.View>
          )}

          {error && (
            <Animated.View
              entering={reduced ? undefined : FadeIn.duration(180)}
              style={styles.notice}
              accessibilityRole="alert"
              accessibilityLiveRegion="assertive"
            >
              <Icon name="warning" size={18} color={c.ink} />
              <Text variant="footnote" weight="500" style={[styles.ink, { flex: 1 }]}>
                {error}
              </Text>
            </Animated.View>
          )}

          <Animated.View layout={layout} style={{ gap: space.sm }}>
            <Press
              onPress={submit}
              disabled={busy}
              style={[styles.primary, { opacity: busy ? 0.6 : 1 }]}
            >
              <Text variant="headline" style={{ color: c.accentInk }}>
                {busy ? t.auth.working : creating ? t.auth.submitCreate : t.auth.submitSignIn}
              </Text>
            </Press>
            {!creating && (
              <Press
                onPress={() => Linking.openURL(`${WEB_URL}/forgot-password`)}
                style={styles.link}
                accessibilityRole="link"
              >
                <Text variant="subhead" style={styles.ink}>
                  {t.auth.forgot}
                </Text>
              </Press>
            )}
          </Animated.View>

          <Animated.View layout={layout} style={styles.languages}>
            {(['en', 'bg'] as const).map((code, i) => (
              <View key={code} style={styles.languageItem}>
                {i > 0 && (
                  <Text variant="footnote" style={styles.muted}>
                    ·
                  </Text>
                )}
                <Press
                  onPress={() => setLanguage(code)}
                  style={styles.languageButton}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: language === code }}
                >
                  <Text
                    variant="footnote"
                    weight={language === code ? '600' : '400'}
                    style={language === code ? styles.ink : styles.muted}
                  >
                    {code === 'en' ? 'English' : 'Български'}
                  </Text>
                </Press>
              </View>
            ))}
          </Animated.View>
        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** Colours follow the phone's appearance, so the sheet is made per palette. */
const sheet = (c: Palette) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.canvas },
    ink: { color: c.ink },
    muted: { color: c.muted },
    page: { flexGrow: 1 },
    band: { flexGrow: 1, minHeight: 230, gap: space.md },
    brand: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm,
      paddingHorizontal: space.xl,
    },
    horizon: { flex: 1, minHeight: 170 },
    form: { paddingHorizontal: space.xl, paddingTop: space.lg, gap: space.lg },
    group: { gap: space.sm },
    input: {
      minHeight: 54,
      paddingHorizontal: space.lg,
      color: c.ink,
      backgroundColor: c.raised,
      borderWidth: 1,
      borderColor: c.control,
      borderRadius: radius.field,
    },
    inputFocused: { borderColor: c.ink },
    hint: { paddingHorizontal: space.lg, marginTop: -space.sm },
    types: { flexDirection: 'row', gap: space.sm },
    type: {
      flex: 1,
      flexDirection: 'row',
      gap: 6,
      minHeight: touch,
      borderRadius: radius.pill,
      borderWidth: 1.5,
      borderColor: 'transparent',
      backgroundColor: c.hover,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: space.sm,
    },
    typeOn: { borderColor: c.ink },
    notice: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.sm,
      borderRadius: radius.field,
      backgroundColor: c.hover,
      padding: space.md,
    },
    primary: {
      minHeight: 54,
      borderRadius: radius.pill,
      backgroundColor: c.accent,
      alignItems: 'center',
      justifyContent: 'center',
    },
    link: { minHeight: touch, alignItems: 'center', justifyContent: 'center' },
    languages: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center' },
    languageItem: { flexDirection: 'row', alignItems: 'center', gap: 2 },
    languageButton: { minHeight: touch, paddingHorizontal: space.sm, justifyContent: 'center' },
  });
