import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';

import { AppStateProvider } from '@/state/AppState';
import { useMapDataUpdates } from '@/state/mapData';
import { colors } from '@/theme';

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: colors.bg, card: colors.panel, primary: colors.accent, text: colors.text, border: colors.border },
};

export default function RootLayout() {
  useMapDataUpdates();
  return (
    <AppStateProvider>
      <ThemeProvider value={theme}>
        <StatusBar style="light" />
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(tabs)" />
        </Stack>
      </ThemeProvider>
    </AppStateProvider>
  );
}
