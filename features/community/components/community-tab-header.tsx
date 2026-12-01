import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';

import { SettingsAction, TabHeader, TabHeaderAction } from '@/ui/tab-header';

/** Busca, salvos, novo post e ajustes. */
export const CommunityTabHeader = ({
  inSubjects,
  canPost,
  flair,
}: {
  inSubjects: boolean;
  canPost: boolean;
  flair?: string;
}) => {
  const { t } = useTranslation();

  // Abre no contexto do feed: sala (a primeira matéria, trocável lá) e categoria filtrada.
  const newPost = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push({
      pathname: '/new-post',
      params: { scope: inSubjects ? 'subject' : 'general', ...(flair ? { flair } : {}) },
    });
  };

  return (
    <TabHeader
      title={t('tabs.community')}
      right={
        <>
          <TabHeaderAction
            icon="search"
            label={t('community.search.title')}
            onPress={() => {
              Haptics.selectionAsync();
              router.push('/forum-search');
            }}
          />
          <TabHeaderAction
            icon="bookmark-outline"
            size={22}
            label={t('community.saved.title')}
            onPress={() => {
              Haptics.selectionAsync();
              router.push('/saved-posts');
            }}
          />
          {canPost ? (
            <TabHeaderAction
              icon="add"
              size={30}
              label={t('community.newPost.title')}
              onPress={newPost}
            />
          ) : null}
          <SettingsAction />
        </>
      }
    />
  );
};
