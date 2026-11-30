import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  View,
} from 'react-native';
import { useRouter, useLocalSearchParams, Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import { usePostHog } from 'posthog-react-native';
import { Container } from '@/ui/container';
import { Text } from '@/ui/text';
import { Button } from '@/ui/button';
import { HeaderTextButton } from '@/ui/header-text-button';
import { Group, Row } from '@/ui/grouped-list';
import { formatSubjectLabel } from '@/utils/subjects';
import { Subject, SubjectTime } from '@/types';
import { timeToMinutes, minutesToTime } from '@/utils/time-mapping';
import { generateRandomId } from '@/utils/generate-random-id';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { useRebuildSchedule } from '@/utils/use-rebuild-schedule';
import { useCalendar } from '@/features/calendar/hooks/use-calendar';
import { useToast } from '@/ui/toast';
import { useColorScheme } from '@/utils/use-color-scheme';
import { SubjectEditor } from '../components/subject-editor';
import { useConfirmDiscard } from '@/utils/use-confirm-discard';

// Default institutional class length, used to keep the end after the start.
const DEFAULT_CLASS_MINUTES = 50;
const LAST_MINUTE = 23 * 60 + 59;

// Deep-copies subjects (subject + schedule entries) so edits don't mutate the store.
const toDraft = (subjects: Subject[] | null): Subject[] =>
  (subjects ?? []).map((subject) => ({
    ...subject,
    schedule: subject.schedule.map((slot) => ({ ...slot })),
  }));

const makeSlot = (): SubjectTime => ({
  weekDay: 1,
  startTime: '08:20',
  endTime: minutesToTime(timeToMinutes('08:20') + DEFAULT_CLASS_MINUTES),
  center: '',
  room: '',
  classCount: 1,
});

const makeManualSubject = (id: string): Subject => ({
  id,
  name: '',
  code: '',
  classGroup: '',
  weeklyClassCount: 1,
  absences: [],
  professors: [],
  schedule: [makeSlot()],
  manual: true,
});

const NEW_SUBJECT = 'new';

const makeNextSlot = (schedule: SubjectTime[]): SubjectTime => {
  const last = schedule[schedule.length - 1];
  if (!last) return makeSlot();
  return { ...last, weekDay: last.weekDay >= 6 ? 1 : last.weekDay + 1 };
};

const slotsOverlap = (a: SubjectTime, b: SubjectTime): boolean =>
  a.weekDay === b.weekDay &&
  timeToMinutes(a.startTime) < timeToMinutes(b.endTime) &&
  timeToMinutes(b.startTime) < timeToMinutes(a.endTime);

const conflictsFor = (subject: Subject): number[] =>
  subject.ignored
    ? []
    : subject.schedule.flatMap((slot, index) =>
        subject.schedule.some(
          (other, otherIndex) => otherIndex !== index && slotsOverlap(slot, other)
        )
          ? [index]
          : []
      );

/** A grade mudou de semestre (virada pelo Moodle) enquanto a tela estava aberta. */
class SemesterChangedError extends Error {}

/**
 * Normaliza as disciplinas manuais antes de salvar. Disciplina que esperava o catálogo e
 * ganhou horário à mão deixa de esperar: o catálogo não sobrescreve o que o aluno pôs.
 */
const cleanSubjects = (subjects: Subject[]): Subject[] =>
  subjects
    .map((subject) => {
      if (!subject.needsCatalogHydration || subject.schedule.length === 0) return subject;
      const { needsCatalogHydration: _done, ...rest } = subject;
      return rest;
    })
    .map((subject) =>
      subject.manual
        ? {
            ...subject,
            name: subject.name.trim(),
            code: subject.code.trim(),
            classGroup: subject.classGroup.trim(),
            weeklyClassCount: subject.schedule.reduce(
              (total, slot) => total + (slot.classCount ?? 1),
              0
            ),
          }
        : subject
    );

/**
 * Duas telas na mesma rota. Sem `subjectId`, a lista: cada disciplina com a
 * chave de mostrar na agenda, e um toque abre a edição. Com `subjectId` (ou
 * "new"), o formulário de uma disciplina, com Cancelar e Salvar no topo.
 */
export const ManageSubjectsScreen = () => {
  const router = useRouter();
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const { bottom } = useSafeAreaInsets();
  const params = useLocalSearchParams<{ fromOnboarding?: string; subjectId?: string }>();
  const fromOnboarding = params.fromOnboarding === 'true';

  const subjects = useEnvironmentStore((state) => state.subjects);
  const setSubjects = useEnvironmentStore((state) => state.setSubjects);
  const { rebuild } = useRebuildSchedule();
  const { getItemsBySubject, restoreItem } = useCalendar();
  const toast = useToast();
  const posthog = usePostHog();

  // "new" vira um id de verdade uma vez só, para o rascunho não mudar de id.
  const [editingId] = useState(() =>
    params.subjectId === NEW_SUBJECT ? generateRandomId() : params.subjectId
  );
  const isNew = params.subjectId === NEW_SUBJECT;
  const [draft, setDraft] = useState<Subject[]>(() => {
    const base = toDraft(subjects);
    return isNew && editingId ? [...base, makeManualSubject(editingId)] : base;
  });
  const [isSaving, setIsSaving] = useState(false);
  const dirty = useRef(false);
  const mountedSemester = useRef(useEnvironmentStore.getState().semester);
  const initialIds = useRef(new Set((subjects ?? []).map((subject) => subject.id)));

  // Na lista, volta a ler o store quando a edição de uma disciplina salva.
  useEffect(() => {
    if (!editingId && !dirty.current) setDraft(toDraft(subjects));
  }, [subjects, editingId]);

  const editing = editingId ? draft.find((subject) => subject.id === editingId) : undefined;
  const isValid = editingId
    ? !!editing &&
      (!editing.manual || editing.name.trim().length > 0) &&
      conflictsFor(editing).length === 0
    : true;

  const patchSubject = (id: string, update: (subject: Subject) => Subject) => {
    dirty.current = true;
    setDraft((current) =>
      current.map((subject) => (subject.id === id ? update(subject) : subject))
    );
  };

  // O diálogo do Android não tem mínimo: término antes do início chega aqui e é recusado.
  const updateSlot = (id: string, slotIndex: number, patch: Partial<SubjectTime>) => {
    const slot = editing?.id === id ? editing.schedule[slotIndex] : undefined;
    if (!slot) return;
    const next = { ...slot, ...patch };
    const start = timeToMinutes(next.startTime);
    const touchesTime = patch.startTime !== undefined || patch.endTime !== undefined;
    if (touchesTime && timeToMinutes(next.endTime) <= start) {
      if (patch.startTime === undefined) {
        toast.show({ message: t('subjects.endBeforeStart'), icon: 'time-outline' });
        return;
      }
      const duration = timeToMinutes(slot.endTime) - timeToMinutes(slot.startTime);
      const end = Math.min(start + (duration > 0 ? duration : DEFAULT_CLASS_MINUTES), LAST_MINUTE);
      if (end <= start) {
        toast.show({ message: t('subjects.startTooLate'), icon: 'time-outline' });
        return;
      }
      next.endTime = minutesToTime(end);
      toast.show({
        message: t('subjects.endAdjusted', { time: next.endTime }),
        icon: 'time-outline',
      });
    }
    patchSubject(id, (subject) => ({
      ...subject,
      schedule: subject.schedule.map((current, index) => (index === slotIndex ? next : current)),
    }));
  };

  const { cancel, leave } = useConfirmDiscard(() => dirty.current);

  const commit = async (next: Subject[]) => {
    // O sync do Moodle pode ter virado o semestre ou trazido matérias com a tela aberta:
    // rascunho de outro semestre não é gravado, e matéria que chegou no meio-tempo fica.
    const latest = useEnvironmentStore.getState();
    if (latest.semester !== mountedSemester.current) throw new SemesterChangedError();
    const draftIds = new Set(next.map((subject) => subject.id));
    const arrived = (latest.subjects ?? []).filter(
      (subject) => !draftIds.has(subject.id) && !initialIds.current.has(subject.id)
    );
    const cleaned = cleanSubjects([...next, ...arrived]);
    setSubjects(cleaned);
    await rebuild(cleaned);
    dirty.current = false;
    return cleaned;
  };

  const save = async () => {
    setIsSaving(true);
    try {
      const saved = await commit(draft);
      posthog.capture('subjects_saved', { count: saved.length, from_onboarding: fromOnboarding });
      // `leave` desliga a confirmação na hora: o `dirty` do último render ainda é true.
      leave(() => {
        if (!fromOnboarding) return router.back();
        // O perfil fica embaixo na pilha (para o voltar); some daqui antes de ir para a home.
        if (router.canDismiss()) router.dismissAll();
        router.replace('/(app)/(tabs)/(home)');
      });
    } catch (error) {
      if (error instanceof SemesterChangedError) {
        Alert.alert(t('subjects.semesterChangedTitle'), t('subjects.semesterChangedBody'));
        leave(() => router.back());
        return;
      }
      console.error('Error saving subjects:', error);
      Alert.alert(t('common.error'), t('subjects.saveFailed'));
    } finally {
      setIsSaving(false);
    }
  };

  // Abrir outra disciplina salva antes as chaves mexidas na lista, para as duas
  // telas não editarem rascunhos diferentes.
  const openEditor = async (subjectId: string) => {
    Haptics.selectionAsync();
    if (dirty.current) {
      try {
        await commit(draft);
      } catch (error) {
        console.error('Error saving subjects:', error);
      }
    }
    router.push({ pathname: '/manage-subjects', params: { subjectId } });
  };

  // "Adicionar disciplina" começa pela busca no catálogo de turmas; o formulário em
  // branco fica como saída de lá ("Adicionar manualmente").
  const openCatalog = async () => {
    Haptics.selectionAsync();
    if (dirty.current) {
      try {
        await commit(draft);
      } catch (error) {
        console.error('Error saving subjects:', error);
      }
    }
    router.push('/add-subject');
  };

  // Exclui na hora e oferece "Desfazer": volta a disciplina (com as faltas, que
  // moram nela) na mesma posição e as tarefas/provas que o rebuild apagou.
  const deleteSubject = async (subject: Subject) => {
    const index = draft.findIndex((s) => s.id === subject.id);
    const removedItems = getItemsBySubject(subject);
    try {
      await commit(draft.filter((s) => s.id !== subject.id));
      leave();
    } catch (error) {
      console.error('Error deleting subject:', error);
      Alert.alert(t('common.error'), t('subjects.saveFailed'));
      return;
    }
    toast.undoable({
      message: t('subjects.deleted', { name: subject.name || subject.code || '' }),
      undo: async () => {
        const current = useEnvironmentStore.getState().subjects ?? [];
        if (current.some((s) => s.id === subject.id)) return;
        const restored = [...current];
        restored.splice(Math.min(Math.max(index, 0), restored.length), 0, subject);
        setSubjects(restored);
        try {
          await rebuild(restored);
          for (const item of removedItems) await restoreItem(item);
        } catch (error) {
          console.error('Error restoring subject:', error);
        }
      },
    });
  };

  const title = isNew
    ? t('subjects.newSubject')
    : editingId
      ? t('subjects.editSubject')
      : t('subjects.editSubjects');

  const header = fromOnboarding ? null : (
    <Stack.Screen
      options={{
        title,
        headerLeft: () => (
          <Pressable hitSlop={10} onPress={cancel} disabled={isSaving}>
            <Text className="text-[17px]">{t('common.cancel')}</Text>
          </Pressable>
        ),
        headerRight: () => (
          <HeaderTextButton
            label={t('common.save')}
            onPress={save}
            disabled={!isValid}
            isLoading={isSaving}
          />
        ),
      }}
    />
  );

  const scrollProps = {
    className: 'flex-1',
    contentContainerClassName: 'px-4 pb-10 pt-5',
    showsVerticalScrollIndicator: false,
    keyboardShouldPersistTaps: 'handled' as const,
    keyboardDismissMode: 'interactive' as const,
    contentInsetAdjustmentBehavior: 'automatic' as const,
  };

  if (editingId) {
    return (
      <Container>
        {header}
        <KeyboardAvoidingView
          className="flex-1"
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView {...scrollProps}>
            {editing ? (
              <SubjectEditor
                subject={editing}
                isNew={isNew}
                conflictingSlotIndices={conflictsFor(editing)}
                onToggleIgnored={() =>
                  patchSubject(editing.id, (subject) => ({
                    ...subject,
                    ignored: !subject.ignored,
                  }))
                }
                onUpdateField={(patch) =>
                  patchSubject(editing.id, (subject) => ({ ...subject, ...patch }))
                }
                onAddSlot={() =>
                  patchSubject(editing.id, (subject) => ({
                    ...subject,
                    schedule: [...subject.schedule, makeNextSlot(subject.schedule)],
                  }))
                }
                onRemoveSlot={(slotIndex) =>
                  patchSubject(editing.id, (subject) => ({
                    ...subject,
                    schedule: subject.schedule.filter((_, index) => index !== slotIndex),
                  }))
                }
                onUpdateSlot={(slotIndex, patch) => updateSlot(editing.id, slotIndex, patch)}
                onDelete={() => deleteSubject(editing)}
              />
            ) : (
              <Text className="mt-8 text-center text-[15px] text-muted-foreground">
                {t('subjects.noneToManage')}
              </Text>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </Container>
    );
  }

  return (
    <Container>
      {header}
      <ScrollView {...scrollProps}>
        {draft.length === 0 ? (
          <View className="items-center px-4 pt-16 pb-8">
            <Text className="text-center text-[20px] font-semibold">
              {t('subjects.emptyTitle')}
            </Text>
            <Text className="mt-2 text-center text-[15px] text-muted-foreground">
              {t('subjects.emptySubtitle')}
            </Text>
          </View>
        ) : (
          <View className="mb-8">
            <Group footer={t('subjects.helperText')}>
              {draft.map((subject) => (
                <Row
                  key={subject.id}
                  title={subject.name || t('subjects.namePlaceholder')}
                  subtitle={
                    subject.pendingClassGroupOptions?.length
                      ? t('subjects.pickClassGroupShort')
                      : conflictsFor(subject).length > 0
                        ? t('subjects.overlapShort')
                        : formatSubjectLabel(subject, t)
                  }
                  onPress={() =>
                    subject.pendingClassGroupOptions?.length
                      ? router.push({
                          pathname: '/add-subject',
                          params: { code: subject.code, replaceId: subject.id },
                        })
                      : openEditor(subject.id)
                  }
                  accessory={
                    <Switch
                      trackColor={{ true: colors.primary }}
                      value={!subject.ignored}
                      onValueChange={() => {
                        Haptics.selectionAsync();
                        patchSubject(subject.id, (s) => ({ ...s, ignored: !s.ignored }));
                      }}
                    />
                  }
                />
              ))}
            </Group>
          </View>
        )}

        <Group>
          <Row title={t('subjects.addSubject')} tint onPress={openCatalog} />
        </Group>
      </ScrollView>

      {fromOnboarding ? (
        <View className="border-t border-border px-4 pt-3" style={{ paddingBottom: bottom + 12 }}>
          <Button size="lg" onPress={save} disabled={isSaving} isLoading={isSaving}>
            <Text variant="body">{t('common.save')}</Text>
          </Button>
        </View>
      ) : null}
    </Container>
  );
};
