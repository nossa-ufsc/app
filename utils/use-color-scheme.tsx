import * as NavigationBar from 'expo-navigation-bar';
import * as React from 'react';
import { Platform } from 'react-native';
import { MMKV } from 'react-native-mmkv';
import { Uniwind, useUniwind } from 'uniwind';

import { COLORS } from '@/theme/colors';

const themeStorage = new MMKV({
  id: 'theme-storage',
});

const storedTheme = themeStorage.getString('theme');
if (storedTheme === 'light' || storedTheme === 'dark') {
  Uniwind.setTheme(storedTheme);
}

function useColorScheme() {
  const { theme } = useUniwind();
  const effectiveColorScheme: 'light' | 'dark' = theme === 'dark' ? 'dark' : 'light';

  async function setColorScheme(newColorScheme: 'light' | 'dark') {
    Uniwind.setTheme(newColorScheme);
    themeStorage.set('theme', newColorScheme);

    if (Platform.OS !== 'android') return;
    try {
      await setNavigationBar(newColorScheme);
    } catch (error) {
      console.error('useColorScheme.tsx", "setColorScheme', error);
    }
  }

  function toggleColorScheme() {
    const newScheme = effectiveColorScheme === 'light' ? 'dark' : 'light';
    return setColorScheme(newScheme);
  }

  return {
    colorScheme: effectiveColorScheme,
    isDarkColorScheme: effectiveColorScheme === 'dark',
    setColorScheme,
    toggleColorScheme,
    colors: COLORS[effectiveColorScheme],
  };
}

/**
 * Set the Android navigation bar color based on the color scheme.
 */
function useInitialAndroidBarSync() {
  const { colorScheme } = useColorScheme();
  React.useEffect(() => {
    if (Platform.OS !== 'android') return;
    setNavigationBar(colorScheme).catch((error) => {
      console.error('useColorScheme.tsx", "useInitialColorScheme', error);
    });
  }, []);
}

export { useColorScheme, useInitialAndroidBarSync };

function setNavigationBar(colorScheme: 'light' | 'dark') {
  return Promise.all([NavigationBar.setStyle(colorScheme === 'dark' ? 'light' : 'dark')]);
}
