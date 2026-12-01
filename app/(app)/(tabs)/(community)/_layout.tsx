import { Stack } from 'expo-router';

import { useStackAnimation } from '@/utils/reduce-motion';

// O cabeçalho é o TabHeader dentro da tela, igual em todas as abas (sem header nativo).
export default function CommunityLayout() {
  const animation = useStackAnimation('default');
  return (
    <Stack screenOptions={{ headerShown: false, animation }}>
      <Stack.Screen name="community" />
    </Stack>
  );
}
