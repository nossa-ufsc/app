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
import { getActiveSubjects } from '@/utils/subjects';
import { useCommunityFeedStore } from '@/features/community/utils/feed-store';

export default function CommunityLayout() {
  const { colors } = useColorScheme();
  const animation = useStackAnimation('default');
  const { t } = useTranslation();
  // "Minhas turmas" só vale com matérias ativas; senão a tela mostra o campus.
  const subjectsScope = useCommunityFeedStore((state) => state.scope === 'subjects');
  const hasSubjects = useEnvironmentStore(
    (state) => getActiveSubjects(state.subjects ?? []).length > 0
  );
  const flair = useCommunityFeedStore((state) => state.flair);
  const inSubjects = subjectsScope && hasSubjects;
  // Vendo o fórum de outro campus não dá para postar nele: some o botão de novo post
  // (nas turmas continua: o post vai para a sala).
  const canPostInCampus = useEnvironmentStore(
    (state) => !state.homeCampus || !state.campus || state.campus === state.homeCampus
  );
  const canPost = inSubjects || canPostInCampus;

  // Abre no contexto do feed: sala (a primeira matéria, trocável lá) e categoria filtrada.
  const newPost = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({
      pathname: '/new-post',
      params: { scope: inSubjects ? 'subject' : 'general', ...(flair ? { flair } : {}) },
    });
  };
  const openSearch = () => {
    Haptics.selectionAsync();
    router.push('/forum-search');
  };
  const openSaved = () => {
    Haptics.selectionAsync();
    router.push('/saved-posts');
  };

  return (
    <Stack screenOptions={{ ...SCREEN_OPTIONS, animation }}>
      <Stack.Screen
        name="community"
        options={{
          headerRight: () => (
            <View className="flex-row items-center gap-4">
              <Pressable
                accessibilityLabel={t('community.search.title')}
                hitSlop={8}
                onPress={openSearch}>
                <Ionicons name="search" size={22} color={colors.primary} />
              </Pressable>
              <Pressable
                accessibilityLabel={t('community.saved.title')}
                hitSlop={8}
                onPress={openSaved}>
                <Ionicons name="bookmark-outline" size={22} color={colors.primary} />
              </Pressable>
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
          // Da direita para a esquerda: ajustes, novo post, salvos e busca (como no headerRight).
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
            {
              type: 'button' as const,
              label: t('community.saved.title'),
              icon: { type: 'sfSymbol' as const, name: 'bookmark' as const },
              onPress: openSaved,
            },
            {
              type: 'button' as const,
              label: t('community.search.title'),
              icon: { type: 'sfSymbol' as const, name: 'magnifyingglass' as const },
              onPress: openSearch,
            },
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
