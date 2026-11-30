import { useEffect, useRef } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { BottomSheetView } from '@gorhom/bottom-sheet';
import { useTranslation } from 'react-i18next';
import { usePostHog } from 'posthog-react-native';
import { Sheet, useSheetRef } from '@/ui/bottom-sheet';
import { Text } from '@/ui/text';
import { Button } from '@/ui/button';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { cn } from '@/utils/cn';
import { getSemesterKey } from '@/features/calendar/utils/academic-calendar';
import { didPresentNewsThisSession } from '@/features/news/news-modal';
import { useSemesterTransitionStore } from '../hooks/use-semester-transition-store';

const MAX_LISTED_SUBJECTS = 6;

/**
 * Resumo do que o Moodle fez sozinho na grade (virada de semestre ou matéria nova), no
 * lugar do pedido de login no CAS. Aparece uma vez; turma agrupada que não deu para
 * desempatar vira um atalho para escolher a turma.
 */
export const MoodleAutoSyncSheet = () => {
  const sheetRef = useSheetRef();
  const router = useRouter();
  const { t } = useTranslation();
  const posthog = usePostHog();
  const autoSync = useSemesterTransitionStore((state) => state.autoSync);
  const markSeen = useSemesterTransitionStore((state) => state.markAutoSyncSeen);
  const markReported = useSemesterTransitionStore((state) => state.markAutoSyncReported);
  const subjects = useEnvironmentStore((state) => state.subjects);
  const semester = useEnvironmentStore((state) => state.semester);
  // Registro já apresentado (`at`): uma matéria nova depois, na mesma sessão, abre de novo.
  const presentedAt = useRef<number | null>(null);

  const pending = (subjects ?? []).filter((s) => s.pendingClassGroupOptions?.length);
  const awaiting = (subjects ?? []).filter((s) => s.needsCatalogHydration).length;

  // Eventos uma vez por registro (mesmo que o resumo nunca chegue a abrir).
  useEffect(() => {
    if (!autoSync || autoSync.reported) return;
    const props = {
      semester: autoSync.semester,
      subjects: autoSync.added.length,
      ambiguous: pending.length,
      awaiting_catalog: awaiting,
    };
    posthog.capture(
      autoSync.kind === 'transition' ? 'semester_auto_synced' : 'semester_auto_subject_added',
      props
    );
    if (pending.length > 0) posthog.capture('semester_auto_ambiguous_group', props);
    markReported();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSync?.at]);

  const visible = !!autoSync && !autoSync.seen && autoSync.semester === semester;

  useEffect(() => {
    if (!visible || !autoSync || presentedAt.current === autoSync.at) return;
    if (didPresentNewsThisSession()) return;
    presentedAt.current = autoSync.at;
    sheetRef.current?.present();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, autoSync?.at]);

  if (!autoSync || autoSync.semester !== semester) return null;

  const semesterKey = getSemesterKey(autoSync.semester);
  const listed = autoSync.added.slice(0, MAX_LISTED_SUBJECTS);
  const remaining = autoSync.added.length - listed.length;
  const close = () => sheetRef.current?.dismiss();

  const go = (path: Parameters<typeof router.push>[0]) => {
    close();
    router.push(path);
  };

  return (
    <Sheet ref={sheetRef} enableDynamicSizing onDismiss={markSeen}>
      <BottomSheetView>
        <View className="px-6 pt-2 pb-8">
          <Text variant="title3" className="mb-1">
            {autoSync.kind === 'transition'
              ? t('semesterTransition.auto.transitionTitle', { semester: semesterKey })
              : t('semesterTransition.auto.addedTitle', { count: autoSync.added.length })}
          </Text>
          <Text variant="body" color="tertiary">
            {autoSync.kind === 'transition'
              ? t('semesterTransition.auto.body')
              : t('semesterTransition.auto.addedBody', { count: autoSync.added.length })}
          </Text>

          {listed.length > 0 && (
            <View className="mt-5 rounded-xl bg-background px-4 py-1">
              {listed.map((name, index) => (
                <View
                  key={`${name}-${index}`}
                  className={index > 0 ? 'border-t border-border py-3' : 'py-3'}>
                  <Text variant="subhead" numberOfLines={1}>
                    {name}
                  </Text>
                </View>
              ))}
              {remaining > 0 && (
                <Text variant="footnote" color="tertiary" className="border-t border-border py-3">
                  {t('semesterTransition.andMore', { count: remaining })}
                </Text>
              )}
            </View>
          )}

          {pending.length > 0 && (
            <View className="mt-5">
              <Text variant="subhead" className="mb-2 font-medium">
                {t('semesterTransition.auto.pickTitle')}
              </Text>
              <View className="rounded-xl bg-background px-4 py-1">
                {pending.map((subject, index) => (
                  <Pressable
                    key={subject.id}
                    accessibilityRole="button"
                    onPress={() =>
                      go({
                        pathname: '/add-subject',
                        params: { code: subject.code, replaceId: subject.id },
                      })
                    }
                    className={cn(
                      'active:opacity-60',
                      index > 0 ? 'border-t border-border py-3' : 'py-3'
                    )}>
                    <Text variant="subhead" className="text-primary" numberOfLines={1}>
                      {t('semesterTransition.auto.pickOne', { code: subject.code })}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          )}

          {awaiting > 0 && (
            <Text variant="footnote" color="tertiary" className="mt-4">
              {t('semesterTransition.auto.awaitingCatalog', { count: awaiting })}
            </Text>
          )}

          <View className="mt-6 gap-2">
            <Button size="lg" onPress={close}>
              <Text>{t('semesterTransition.close')}</Text>
            </Button>
            <Button size="lg" variant="plain" onPress={() => go('/add-subject')}>
              <Text className="text-primary">{t('semesterTransition.auto.missing')}</Text>
            </Button>
          </View>
        </View>
      </BottomSheetView>
    </Sheet>
  );
};
