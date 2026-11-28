import { ScrollView, View } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useQuery } from 'convex/react';
import { useTranslation } from 'react-i18next';

import { api } from '@/convex/_generated/api';
import { Text } from '@/ui/text';
import { getDateLocale } from '@/utils/i18n/get-date-locale';
import { cn } from '@/utils/cn';
import { PostBody } from '../components/post-markdown';
import { PostSkeleton } from '../components/post-skeleton';

/** "27 de nov., 14:03": a hora importa, várias edições cabem num dia. */
const formatMoment = (timestamp: number) =>
  new Date(timestamp).toLocaleString(getDateLocale(), {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

type Version = {
  key: string;
  label: string;
  title: string;
  body: string;
  bodyFormat: 'markdown' | 'plain';
};

/**
 * Histórico de edição de um post: a versão atual e as anteriores, da mais nova para a
 * mais antiga. Mesmo renderizador do post (spoiler continua coberto, links checados).
 */
export const PostHistoryScreen = () => {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const history = useQuery(api.posts.listRevisions, id ? { postId: id } : 'skip');

  if (history === undefined) {
    return (
      <>
        <Stack.Screen options={{ title: t('community.history.title') }} />
        <PostSkeleton />
      </>
    );
  }

  if (history === null) {
    return (
      <>
        <Stack.Screen options={{ title: t('community.history.title') }} />
        <View className="flex-1 items-center justify-center bg-background px-8 pb-24">
          <Text className="text-center text-[17px] text-muted-foreground">
            {t('community.post.unavailable')}
          </Text>
        </View>
      </>
    );
  }

  const total = history.previous.length;
  const versions: Version[] = [
    {
      key: 'current',
      label: t('community.history.current', { date: formatMoment(history.current.since) }),
      ...history.current,
    },
    ...history.previous.map((version, index) => ({
      key: version._id,
      label:
        index === total - 1
          ? t('community.history.original', { date: formatMoment(version.since) })
          : t('community.history.edited', { date: formatMoment(version.since) }),
      title: version.title,
      body: version.body,
      bodyFormat: version.bodyFormat,
    })),
  ];

  return (
    <>
      <Stack.Screen options={{ title: t('community.history.title') }} />
      <ScrollView
        className="flex-1 bg-background"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="px-4 pt-2 pb-16">
        <Text className="text-[13px] leading-[18px] text-muted-foreground">
          {t('community.history.explainer')}
        </Text>
        {versions.map((version, index) => (
          <View
            key={version.key}
            className={cn('py-5', index > 0 && 'border-t border-border')}
            accessibilityLabel={version.label}>
            <Text
              className={cn(
                'text-[13px] font-semibold',
                index === 0 ? 'text-primary' : 'text-muted-foreground'
              )}>
              {version.label}
            </Text>
            <Text className="mt-1.5 text-[19px] leading-6 font-semibold">{version.title}</Text>
            {version.body ? <PostBody body={version.body} format={version.bodyFormat} /> : null}
          </View>
        ))}
      </ScrollView>
    </>
  );
};
