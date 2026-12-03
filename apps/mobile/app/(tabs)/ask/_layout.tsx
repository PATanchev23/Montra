import { Stack } from 'expo-router';

/** Ask Montra draws its own top line, so the stack draws no header. */
export default function AskStack() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
    </Stack>
  );
}
