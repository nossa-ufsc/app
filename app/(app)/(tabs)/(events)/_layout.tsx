import { getSettingsHeaderItems, HeaderButton } from '@/ui/header-button';
import { getHeaderTitleItems, HeaderTitle } from '@/ui/header-title';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useStackAnimation } from '@/utils/reduce-motion';
import { router, Stack } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';

export default function EventsLayout() {
  const { colors } = useColorScheme();
  const animation = useStackAnimation('default');
  const { t } = useTranslation();

  const newEvent = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push('/new-event');
  };

  return (
    <Stack screenOptions={{ ...SCREEN_OPTIONS, animation }}>
      <Stack.Screen
        name="events"
        options={{
          headerRight: () => (
            <View className="flex-row items-center gap-4">
              <Pressable accessibilityLabel={t('events.newEvent')} hitSlop={8} onPress={newEvent}>
                <Ionicons name="add" size={28} color={colors.primary} />
              </Pressable>
              <HeaderButton onPress={() => router.push('/modal')} />
            </View>
          ),
          unstable_headerRightItems: () => [
            ...getSettingsHeaderItems(() => router.push('/modal')),
            {
              type: 'button' as const,
              label: t('events.newEvent'),
              icon: { type: 'sfSymbol' as const, name: 'plus' as const },
              tintColor: colors.primary,
              onPress: newEvent,
              sharesBackground: false,
            },
          ],
          headerLeft: () => <HeaderTitle title={t('tabs.events')} />,
          unstable_headerLeftItems: () => getHeaderTitleItems(t('tabs.events')),
          title: '',
          headerStyle: { backgroundColor: colors.background },
        }}
      />
    </Stack>
  );
}

const SCREEN_OPTIONS = {
  headerShadowVisible: false,
} as const;
