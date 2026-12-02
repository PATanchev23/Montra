import { Stack } from 'expo-router';
import { useT } from '../../../src/i18n';
import { useColors } from '../../../src/theme';

export default function SettingsStack() {
  const t = useT();
  const c = useColors();
  return (
    <Stack
      screenOptions={{
        headerLargeTitle: true,
        headerShadowVisible: false,
        headerLargeTitleShadowVisible: false,
        headerStyle: { backgroundColor: c.canvas },
        headerLargeStyle: { backgroundColor: c.canvas },
        headerTitleStyle: { color: c.ink },
        headerLargeTitleStyle: { fontFamily: 'Geist_600SemiBold', color: c.ink },
      }}
    >
      <Stack.Screen name="index" options={{ title: t.settings.title }} />
    </Stack>
  );
}
