import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, TextInput, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useQuery } from 'convex/react';
import { useTranslation } from 'react-i18next';
import { usePostHog } from 'posthog-react-native';

import { api } from '@/convex/_generated/api';
import { Text } from '@/ui/text';
import { Group, GroupLabel, Row } from '@/ui/grouped-list';
import { useToast } from '@/ui/toast';
import { Campus } from '@/types';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { useRebuildSchedule } from '@/utils/use-rebuild-schedule';
import { CAMPUS_LABELS } from '@/features/settings/utils/const';
import { getSemesterKey } from '@/features/calendar/utils/academic-calendar';
import {
  groupOfferingsBySubject,
  offeringToSubject,
  summarizeOfferingSchedule,
  type CatalogOffering,
} from '../utils/catalog';
import { applyClassGroupChoice } from '@/features/semester-transition/utils/reconcile-moodle-semester';
import { syncCatalogEnrollments } from '@/features/semester-transition/utils/run-moodle-semester-sync';

const useDebounced = (value: string, delay = 300) => {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
};

/** Semestre (YYYYN) e campus em que se busca: os da grade do aluno. */
const useCatalogScope = () => {
  const storedSemester = useEnvironmentStore((state) => state.semester);
  const campus =
    useEnvironmentStore((state) => state.homeCampus ?? state.campus) ?? Campus.FLORIANOPOLIS;
  // Grade de um semestre que já passou (ainda não virou) busca no semestre de agora.
  const byDate = Number(getSemesterKey(null).replace('.', ''));
  const semester = Math.max(storedSemester ?? 0, byDate);
  const semesterKey = getSemesterKey(semester);
  return { semester, semesterKey, campus };
};

const Spinner = () => {
  const { colors } = useColorScheme();
  return (
    <View className="h-24 items-center justify-center">
      <ActivityIndicator color={colors.grey} />
    </View>
  );
};

/**
 * "Adicionar disciplina": busca no catálogo de turmas do semestre (Cadastro de Turmas
 * do CAGR) por código, nome ou professor. Com `code`, a lista de turmas da disciplina;
 * escolhida a turma, ela entra na grade já com horários, salas e professores. Quem não
 * achar a disciplina vai para o formulário manual.
 */
export const AddSubjectScreen = () => {
  const { code, replaceId } = useLocalSearchParams<{ code?: string; replaceId?: string }>();
  return code ? <ClassGroupPicker code={code} replaceId={replaceId} /> : <CatalogSearch />;
};

const CatalogSearch = () => {
  const router = useRouter();
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const { semester, semesterKey, campus } = useCatalogScope();
  const subjects = useEnvironmentStore((state) => state.subjects);

  const [text, setText] = useState('');
  const query = useDebounced(text.trim());
  const results = useQuery(
    api.courseCatalog.search,
    query.length >= 2 ? { semester, campus, query } : 'skip'
  );

  const found = useMemo(() => groupOfferingsBySubject(results ?? []), [results]);
  const ownedCodes = useMemo(
    () => new Set((subjects ?? []).map((subject) => subject.code.trim().toUpperCase())),
    [subjects]
  );

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen options={{ title: t('subjects.addSubject') }} />
      <ScrollView
        className="flex-1"
        contentContainerClassName="pb-10"
        stickyHeaderIndices={[0]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentInsetAdjustmentBehavior="automatic">
        <View className="bg-background px-4 pt-2 pb-3">
          <View className="h-11 flex-row items-center gap-2 rounded-xl bg-gray-500/10 px-3">
            <Ionicons name="search" size={17} color={colors.grey} />
            <TextInput
              value={text}
              onChangeText={setText}
              autoFocus
              autoCorrect={false}
              returnKeyType="search"
              clearButtonMode="while-editing"
              placeholder={t('subjects.catalog.placeholder')}
              placeholderTextColor={colors.grey}
              className="flex-1 text-[17px] text-foreground"
            />
          </View>
          <Text className="mt-2 px-1 text-[13px] text-muted-foreground">
            {t('subjects.catalog.scope', { semester: semesterKey, campus: CAMPUS_LABELS[campus] })}
          </Text>
        </View>
        <View className="gap-8 px-4 pt-1">
          {query.length < 2 ? null : results === undefined ? (
            <Spinner />
          ) : found.length === 0 ? (
            <Text className="px-1 text-[15px] text-muted-foreground">
              {t('subjects.catalog.empty', { query })}
            </Text>
          ) : (
            <Group>
              {found.map(({ code, name }) => {
                const owned = ownedCodes.has(code);
                return (
                  <Row
                    key={code}
                    title={name}
                    subtitle={owned ? t('subjects.catalog.alreadyAdded') : code}
                    chevron={!owned}
                    onPress={
                      owned
                        ? undefined
                        : () => {
                            Haptics.selectionAsync();
                            router.push({ pathname: '/add-subject', params: { code } });
                          }
                    }
                  />
                );
              })}
            </Group>
          )}
          <Group>
            <Row
              title={t('subjects.catalog.addManually')}
              tint
              onPress={() => {
                Haptics.selectionAsync();
                router.replace({ pathname: '/manage-subjects', params: { subjectId: 'new' } });
              }}
            />
          </Group>
        </View>
      </ScrollView>
    </View>
  );
};

/**
 * Com `replaceId`, escolhe a turma de uma disciplina que já está na grade (turma agrupada
 * do Moodle que não deu para desempatar): mantém faltas e o resto, troca só turma e horário.
 */
const ClassGroupPicker = ({ code: rawCode, replaceId }: { code: string; replaceId?: string }) => {
  const code = rawCode.trim().toUpperCase();
  const router = useRouter();
  const { t } = useTranslation();
  const toast = useToast();
  const posthog = usePostHog();
  const { rebuild } = useRebuildSchedule();
  const setSubjects = useEnvironmentStore((state) => state.setSubjects);
  const storedSemester = useEnvironmentStore((state) => state.semester);
  const scope = useCatalogScope();
  // Escolher a turma de uma disciplina da grade: vale o semestre da grade, não o da data.
  const semester = replaceId && storedSemester ? storedSemester : scope.semester;
  const semesterKey = getSemesterKey(semester);
  const { campus } = scope;
  const [isSaving, setIsSaving] = useState(false);
  const weekdayAbbr = t('common.weekdaysAbbr', { returnObjects: true }) as string[];

  const replacing = useEnvironmentStore((state) =>
    replaceId ? state.subjects?.find((s) => s.id === replaceId) : undefined
  );
  const options = replacing?.pendingClassGroupOptions;

  const results = useQuery(api.courseCatalog.search, { semester, campus, query: code });
  const offerings = (results ?? [])
    .filter(
      (offering) =>
        offering.subjectCode === code && (!options?.length || options.includes(offering.classGroup))
    )
    // Turmas do curso do aluno primeiro (ordem guardada em `pendingClassGroupOptions`).
    .sort((a, b) =>
      options?.length ? options.indexOf(a.classGroup) - options.indexOf(b.classGroup) : 0
    );
  // Opções que o catálogo não tem (outro campus, catálogo ainda não publicado, offline):
  // dá para escolher mesmo assim; o horário vem quando o catálogo trouxer a turma.
  const missingOptions = (options ?? []).filter(
    (group) => !offerings.some((offering) => offering.classGroup === group)
  );

  const choose = async (classGroup: string, offering: CatalogOffering | null) => {
    if (!replacing || isSaving) return;
    Haptics.selectionAsync();
    setIsSaving(true);
    try {
      const updated = applyClassGroupChoice(replacing, classGroup, offering ? [offering] : null);
      const next = (useEnvironmentStore.getState().subjects ?? []).map((s) =>
        s.id === replacing.id ? updated : s
      );
      setSubjects(next);
      await rebuild(next);
      syncCatalogEnrollments().catch(() => {});
      posthog.capture('semester_auto_group_chosen', { semester, from_catalog: !!offering });
      toast.show({
        message: t('subjects.catalog.groupChosen', { group: classGroup }),
        icon: 'checkmark-circle',
      });
      router.back();
    } catch (error) {
      console.error('Error choosing class group:', error);
      toast.show({ message: t('subjects.saveFailed'), icon: 'alert-circle' });
      setIsSaving(false);
    }
  };

  const add = async (offering: CatalogOffering) => {
    if (replaceId) {
      // A disciplina sumiu da grade enquanto a tela estava aberta (ex.: grade do CAGR).
      if (!replacing) return router.back();
      return choose(offering.classGroup, offering);
    }
    if (isSaving) return;
    Haptics.selectionAsync();
    setIsSaving(true);
    try {
      const subject = offeringToSubject(offering);
      const current = useEnvironmentStore.getState().subjects ?? [];
      const next = current.some((s) => s.code.trim().toUpperCase() === subject.code)
        ? current
        : [...current, subject];
      setSubjects(next);
      await rebuild(next);
      posthog.capture('subject_added_from_catalog', {
        semester,
        campus,
        has_schedule: offering.schedule.length > 0,
      });
      toast.show({
        message: t('subjects.catalog.added', { name: subject.name }),
        icon: 'checkmark-circle',
      });
      // Sai da escolha de turma e da busca de uma vez.
      router.dismiss(2);
    } catch (error) {
      console.error('Error adding subject from catalog:', error);
      toast.show({ message: t('subjects.saveFailed'), icon: 'alert-circle' });
      setIsSaving(false);
    }
  };

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen options={{ title: code }} />
      <ScrollView
        className="flex-1"
        contentContainerClassName="gap-8 px-4 pt-5 pb-10"
        contentInsetAdjustmentBehavior="automatic">
        {results === undefined ? (
          <Spinner />
        ) : (
          <>
            <View className="px-1">
              <Text className="text-[28px] leading-[34px] font-semibold">
                {offerings[0]?.subjectName ?? replacing?.name ?? code}
              </Text>
              <Text className="mt-1 text-[15px] text-muted-foreground">
                {t('subjects.catalog.scope', {
                  semester: semesterKey,
                  campus: CAMPUS_LABELS[campus],
                })}
              </Text>
            </View>
            <View>
              <GroupLabel title={t('subjects.catalog.pickClassGroup')} />
              <Group>
                {offerings.map((offering) => (
                  <Row
                    key={offering.classGroup}
                    title={t('common.classGroup', { group: offering.classGroup })}
                    onPress={isSaving ? undefined : () => add(offering)}>
                    <Text className="mt-0.5 text-[15px] leading-5 text-muted-foreground">
                      {summarizeOfferingSchedule(offering.schedule, weekdayAbbr) ||
                        t('subjects.catalog.noSchedule')}
                    </Text>
                    {offering.professors.length ? (
                      <Text
                        className="mt-0.5 text-[13px] leading-[18px] text-muted-foreground"
                        numberOfLines={2}>
                        {offering.professors.join(', ')}
                      </Text>
                    ) : null}
                  </Row>
                ))}
                {replacing
                  ? missingOptions.map((group) => (
                      <Row
                        key={group}
                        title={t('common.classGroup', { group })}
                        subtitle={t('subjects.catalog.notInCatalog')}
                        onPress={isSaving ? undefined : () => choose(group, null)}
                      />
                    ))
                  : null}
              </Group>
            </View>
            {replacing ? (
              <Group>
                <Row
                  title={t('subjects.editSubject')}
                  tint
                  onPress={() =>
                    router.replace({
                      pathname: '/manage-subjects',
                      params: { subjectId: replacing.id },
                    })
                  }
                />
              </Group>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );
};
