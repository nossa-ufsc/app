import { getSettingsHeaderItems, HeaderButton } from '@/ui/header-button';
import { getHeaderTitleItems, HeaderTitle } from '@/ui/header-title';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useStackAnimation } from '@/utils/reduce-motion';
import { router, Stack } from 'expo-router';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import { useEnvironmentStore } from '@/utils/use-environment-store';

export default function CommunityLayout() {
  const { colors } = useColorScheme();
  const animation = useStackAnimation('default');
  const { t } = useTranslation();
  // Vendo o fórum de outro campus não dá para postar nele: some o botão de novo post.
  const canPost = useEnvironmentStore(
    (state) => !state.homeCampus || !state.campus || state.campus === state.homeCampus
  );

  const newPost = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({ pathname: '/new-post', params: { scope: 'general' } });
  };

  return (
    <Stack screenOptions={{ ...SCREEN_OPTIONS, animation }}>
      <Stack.Screen
        name="community"
        options={{
          headerRight: () => (
            <View className="flex-row items-center gap-4">
              {canPost ? (
                <Pressable
                  accessibilityLabel={t('community.newPost.title')}
                  hitSlop={8}
                  onPress={newPost}>
                  <Ionicons name="add" size={28} color={colors.primary} />
                </Pressable>
              ) : null}
              <HeaderButton onPress={() => router.push('/modal')} />
            </View>
          ),
          unstable_headerRightItems: () => [
            ...getSettingsHeaderItems(() => router.push('/modal')),
            ...(canPost
              ? [
                  {
                    type: 'button' as const,
                    label: t('community.newPost.title'),
                    icon: { type: 'sfSymbol' as const, name: 'plus' as const },
                    tintColor: colors.primary,
                    onPress: newPost,
                    sharesBackground: false,
                  },
                ]
              : []),
          ],
          headerLeft: () => <HeaderTitle title={t('tabs.community')} />,
          unstable_headerLeftItems: () => getHeaderTitleItems(t('tabs.community')),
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
