import { Geist_500Medium, Geist_600SemiBold, useFonts } from '@expo-google-fonts/geist';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { ApiError } from '../src/api/client';
import { restoreLanguage, useT } from '../src/i18n';
import { restoreSession, useSession } from '../src/session';
import { useColors } from '../src/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

// Sheets (add, businesses) always open over the tabs, even after a reload or a deep link.
export const unstable_settings = { anchor: '(tabs)' };

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // A refused request will not succeed on a retry; a dropped connection may.
      retry: (count, error) =>
        count < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
    },
  },
});

// Data refreshes when the app comes back to the foreground, as a web tab does on focus.
AppState.addEventListener('change', (status) => {
  if (Platform.OS !== 'web') focusManager.setFocused(status === 'active');
});

export default function RootLayout() {
  const [fontsLoaded] = useFonts({ Geist_500Medium, Geist_600SemiBold });
  const session = useSession();
  const c = useColors();
  const t = useT();

  useEffect(() => {
    restoreLanguage().finally(restoreSession);
  }, []);

  const ready = fontsLoaded && session.status !== 'loading';
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);
  if (!ready) return null;

  const signedIn = session.status === 'signedIn';
  const hasBusiness = signedIn && session.businessId !== null;
  const base = c.scheme === 'dark' ? DarkTheme : DefaultTheme;
  const theme = {
    ...base,
    colors: {
      ...base.colors,
      primary: c.accent,
      background: c.canvas,
      card: c.canvas,
      text: c.ink,
      border: c.line,
    },
  };

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider value={theme}>
          <StatusBar style={c.scheme === 'dark' ? 'light' : 'dark'} />
          <Stack
            screenOptions={{ headerShadowVisible: false, headerBackButtonDisplayMode: 'minimal' }}
          >
            <Stack.Protected guard={!signedIn}>
              <Stack.Screen name="sign-in" options={{ headerShown: false }} />
            </Stack.Protected>
            <Stack.Protected guard={signedIn && !hasBusiness}>
              <Stack.Screen name="no-business" options={{ headerShown: false }} />
            </Stack.Protected>
            <Stack.Protected guard={hasBusiness}>
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              <Stack.Screen name="transaction/[id]" options={{ title: t.detail.title }} />
              <Stack.Screen name="outlook" options={{ title: t.outlook.title }} />
              <Stack.Screen
                name="add"
                options={{
                  presentation: 'formSheet',
                  sheetAllowedDetents: [0.92],
                  sheetGrabberVisible: true,
                  sheetCornerRadius: 26,
                  headerShown: false,
                  contentStyle: { backgroundColor: c.surface },
                }}
              />
              <Stack.Screen
                name="businesses"
                options={{
                  presentation: 'formSheet',
                  sheetAllowedDetents: [0.5, 0.92],
                  sheetGrabberVisible: true,
                  sheetCornerRadius: 26,
                  headerShown: false,
                  contentStyle: { backgroundColor: c.surface },
                }}
              />
            </Stack.Protected>
          </Stack>
        </ThemeProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}
