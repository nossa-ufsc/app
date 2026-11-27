import { Stack } from 'expo-router';

import { useStackAnimation } from '@/utils/reduce-motion';

// Mapa em tela cheia: busca, filtros e card ficam sobre o mapa, sem cabeçalho nativo.
export default function MapLayout() {
  const animation = useStackAnimation('default');
  return (
    <Stack screenOptions={{ headerShown: false, animation }}>
      <Stack.Screen name="map" />
    </Stack>
  );
}
