import { Stack } from 'expo-router';

/** The screen opens on its own hero, so the stack draws no header. */
export default function CashFlowStack() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
    </Stack>
  );
}
