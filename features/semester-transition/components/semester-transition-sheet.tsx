import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { BottomSheetView } from '@gorhom/bottom-sheet';
import { useTranslation } from 'react-i18next';
import { usePostHog } from 'posthog-react-native';
import type { AcademicCalendar, Subject } from '@/types';
import { Sheet, useSheetRef } from '@/ui/bottom-sheet';
import { Text } from '@/ui/text';
import { Button } from '@/ui/button';
import { getDateLocale } from '@/utils/i18n/get-date-locale';
import { fromIsoDate, getSemesterKey } from '@/features/calendar/utils/academic-calendar';
import { useCAGRLogin } from '@/features/onboarding/hooks/use-cagr-login';
import { UnifiedAuthModal } from '@/features/moodle/components/unified-auth-modal';
import { useMoodleStore } from '@/features/moodle/hooks/use-moodle-store';
import { didPresentNewsThisSession } from '@/features/news/news-modal';
import { useSemesterTransition } from '../hooks/use-semester-transition';
import { useSemesterTransitionStore } from '../hooks/use-semester-transition-store';
import { getReadyDate, semesterKeyToNumber } from '../utils/semester-transition';

type Phase = 'intro' | 'syncing' | 'done' | 'notYet' | 'error';

const MAX_LISTED_SUBJECTS = 6;
/** Sync do Moodle "recente" o bastante para confiar que o semestre novo não veio por ele. */
const MOODLE_FRESH_SYNC_MS = 35 * 60 * 1000;

// Uma vez por abertura do app, mesmo que a home remonte (troca de aba).
let hasPresentedThisSession = false;

const formatDay = (date: Date) =>
  date.toLocaleDateString(getDateLocale(), { day: 'numeric', month: 'short' });

/**
 * Aviso de virada de semestre: aparece depois do resultado dos ajustes de matrícula
 * (calendário do DAE) quando a grade salva ainda é do semestre anterior, e leva ao
 * login do CAS para trazer a grade nova (o CAS não emite refresh token).
 */
export const SemesterTransitionSheet = () => {
  const sheetRef = useSheetRef();
  const { t } = useTranslation();
  const posthog = usePostHog();
  const { target, shouldPrompt } = useSemesterTransition();
  const { reloadSubjects, unifiedAuth } = useCAGRLogin();
  const snooze = useSemesterTransitionStore((state) => state.snooze);

  const [phase, setPhase] = useState<Phase>('intro');
  const [imported, setImported] = useState<Subject[]>([]);
  const [cagrSemester, setCagrSemester] = useState<string | null>(null);
  // O alvo é congelado ao abrir: a grade nova muda o `semester` do store e faria o
  // hook devolver null no meio da tela de sucesso.
  const [shown, setShown] = useState<AcademicCalendar | null>(null);
  const phaseRef = useRef<Phase>('intro');
  phaseRef.current = phase;

  // Com o Moodle conectado, quem vira o semestre primeiro é o sync automático (Moodle +
  // catálogo). O pedido de login no CAS só aparece depois de um sync recente que não
  // trouxe o semestre novo (fallback), ou se o Moodle não está disponível.
  const moodleConnected = useMoodleStore((state) => state.isConnected && !state.tokenExpired);
  const moodleSyncing = useMoodleStore((state) => state.isSyncing);
  const moodleSyncedAt = useMoodleStore((state) => state.lastReconciledAt);
  const moodleSettled =
    !moodleConnected ||
    (!moodleSyncing &&
      moodleSyncedAt !== null &&
      Date.now() - moodleSyncedAt < MOODLE_FRESH_SYNC_MS);

  useEffect(() => {
    if (!shouldPrompt || !target || !moodleSettled) return;
    if (hasPresentedThisSession || didPresentNewsThisSession()) return;
    hasPresentedThisSession = true;
    setShown(target);
    posthog.capture('semester_transition_prompt_shown', { semester: target.semester });
    if (moodleConnected) {
      posthog.capture('semester_auto_fallback_cagr', { semester: target.semester });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shouldPrompt, target, moodleSettled]);

  // O Sheet só existe depois que `shown` é definido.
  useEffect(() => {
    if (shown) sheetRef.current?.present();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  if (!shown) return null;

  const handleUpdate = async () => {
    setPhase('syncing');
    try {
      // No "ainda não" a grade e as personalizações atuais ficam como estão.
      const result = await reloadSubjects({
        skipConfirm: true,
        minSemester: semesterKeyToNumber(shown.semester),
      });
      if (result.applied) {
        setImported(result.subjects);
        setPhase('done');
        posthog.capture('semester_transition_synced', {
          semester: shown.semester,
          subjects: result.subjects.length,
        });
      } else {
        // Resultado publicado, mas o CAGR ainda devolve o semestre anterior.
        setCagrSemester(result.semester !== null ? getSemesterKey(result.semester) : null);
        snooze(shown.semester);
        setPhase('notYet');
        posthog.capture('semester_transition_not_yet', {
          semester: shown.semester,
          cagrSemester: result.semester,
        });
      }
    } catch (error) {
      // Fechou o login do idUFSC: volta ao convite, sem tratar como erro.
      if ((error as { cancelledByUser?: boolean } | null)?.cancelledByUser) {
        setPhase('intro');
        return;
      }
      setPhase('error');
      posthog.capture('semester_transition_error', {
        semester: shown.semester,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const handleDismiss = () => {
    // Fechou sem atualizar (arrastou, "Agora não" ou depois de um erro) → pergunta de
    // novo em alguns dias. "notYet" já adiou; "done" não precisa.
    if (phaseRef.current === 'intro' || phaseRef.current === 'error') {
      snooze(shown.semester);
      posthog.capture('semester_transition_snoozed', { semester: shown.semester });
    }
  };

  const close = () => sheetRef.current?.dismiss();

  return (
    <>
      <Sheet
        ref={sheetRef}
        enableDynamicSizing
        enablePanDownToClose={phase !== 'syncing'}
        onDismiss={handleDismiss}>
        <BottomSheetView>
          <View className="px-6 pt-2 pb-8">
            {phase === 'intro' || phase === 'syncing' ? (
              <IntroContent calendar={shown} />
            ) : phase === 'done' ? (
              <DoneContent semester={shown.semester} subjects={imported} />
            ) : phase === 'notYet' ? (
              <View>
                <Text variant="title3" className="mb-2">
                  {t('semesterTransition.notYetTitle')}
                </Text>
                <Text variant="body" color="tertiary">
                  {cagrSemester
                    ? t('semesterTransition.notYetBody', { current: cagrSemester })
                    : t('semesterTransition.notYetBodyGeneric')}
                </Text>
              </View>
            ) : (
              <View>
                <Text variant="title3" className="mb-2">
                  {t('semesterTransition.errorTitle')}
                </Text>
                <Text variant="body" color="tertiary">
                  {t('semesterTransition.errorBody')}
                </Text>
              </View>
            )}

            <View className="mt-6 gap-2">
              {phase === 'intro' || phase === 'syncing' || phase === 'error' ? (
                <>
                  <Button size="lg" onPress={handleUpdate} isLoading={phase === 'syncing'}>
                    <Text>
                      {phase === 'error'
                        ? t('semesterTransition.retry')
                        : t('semesterTransition.update')}
                    </Text>
                  </Button>
                  <Button size="lg" variant="plain" onPress={close} disabled={phase === 'syncing'}>
                    <Text className="text-primary">{t('semesterTransition.later')}</Text>
                  </Button>
                </>
              ) : (
                <Button size="lg" onPress={close}>
                  <Text>{t('semesterTransition.close')}</Text>
                </Button>
              )}
            </View>
          </View>
        </BottomSheetView>
      </Sheet>
      <UnifiedAuthModal {...unifiedAuth} />
    </>
  );
};

const IntroContent = ({ calendar }: { calendar: AcademicCalendar }) => {
  const { t } = useTranslation();
  return (
    <View>
      <Text variant="footnote" color="tertiary" className="mb-1">
        {t('semesterTransition.eyebrow', { semester: calendar.semester })}
      </Text>
      <Text variant="title3" className="mb-2">
        {t('semesterTransition.title')}
      </Text>
      <Text variant="body" color="tertiary">
        {t('semesterTransition.body')}
      </Text>

      <View className="mt-5 rounded-xl bg-background px-4">
        <InfoRow
          label={t('semesterTransition.enrollmentResult')}
          value={formatDay(getReadyDate(calendar))}
        />
        <View className="h-px bg-border" />
        <InfoRow
          label={t('semesterTransition.classesStart')}
          value={formatDay(fromIsoDate(calendar.startDate))}
        />
      </View>
    </View>
  );
};

const InfoRow = ({ label, value }: { label: string; value: string }) => (
  <View className="flex-row items-center justify-between py-3">
    <Text variant="subhead" color="tertiary">
      {label}
    </Text>
    <Text variant="subhead" className="font-medium">
      {value}
    </Text>
  </View>
);

const DoneContent = ({ semester, subjects }: { semester: string; subjects: Subject[] }) => {
  const { t } = useTranslation();
  const listed = subjects.slice(0, MAX_LISTED_SUBJECTS);
  const remaining = subjects.length - listed.length;
  return (
    <View>
      <Text variant="title3" className="mb-1">
        {t('semesterTransition.doneTitle', { semester })}
      </Text>
      <Text variant="body" color="tertiary">
        {t('semesterTransition.doneBody', { count: subjects.length })}
      </Text>
      {listed.length > 0 && (
        <View className="mt-5 rounded-xl bg-background px-4 py-1">
          {listed.map((subject, index) => (
            <View key={subject.id} className={index > 0 ? 'border-t border-border py-3' : 'py-3'}>
              <Text variant="subhead" numberOfLines={1}>
                {subject.name}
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
    </View>
  );
};
