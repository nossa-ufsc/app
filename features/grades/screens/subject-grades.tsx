import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Stack, useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { usePostHog } from 'posthog-react-native';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';

import { Text } from '@/ui/text';
import { Group, Row } from '@/ui/grouped-list';
import { SectionHeader } from '@/ui/section-header';
import { useActionSheet } from '@/ui/action-sheet';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { useBrand } from '@/theme/brand';
import { syncMoodleSubjectDetails } from '@/features/moodle/hooks/use-moodle-sync';
import { useMoodleStore } from '@/features/moodle/hooks/use-moodle-store';
import type { Id } from '@/convex/_generated/dataModel';
import { GradeStat, projectedGrades } from '../components/grade-stat';
import { simulateGrades } from '@/features/moodle/utils/grade-simulator';
import { outcomeOf, RECOVERY_MIN } from '../utils/ufsc';
import { useSubjectAbsence } from '@/features/home/hooks/use-subject-absence';
import { GradeComposition } from '../components/grade-composition';
import {
  GradeEditSheet,
  type GradeEditMode,
  type GradeEditSheetHandle,
} from '../components/grade-edit-sheet';
import { ClassSuggestions, ShareSchemeRow } from '../components/class-suggestions';
import { newCustomItemId, useGradePlanStore } from '../hooks/use-grade-plan-store';
import { useSubjectGrades } from '../hooks/use-subject-grades';
import type { ResolvedItem } from '../types';
import { useToast } from '@/ui/toast';
import { moodleGroupName } from '@/features/moodle/utils/display-names';
import {
  ceilTenth,
  decimal,
  itemValueLabel,
  neededDecimal,
  noCapture,
  weightLabel,
} from '../utils/format';

const tabular = { fontVariant: ['tabular-nums' as const] };

const itemSubtitle = (t: TFunction, item: ResolvedItem, hint?: string | null) =>
  [
    item.weightPct > 0 ? t('grades.weight', { weight: weightLabel(item.weightPct) }) : null,
    item.source === 'manual' ? t('grades.yourGrade') : null,
    item.simulated10 !== null ? t('grades.simulatedTag') : null,
    hint ?? null,
  ]
    .filter(Boolean)
    .join(' · ') || null;

/** Lista em grupos (categorias do Moodle) mantendo a ordem. */
const groupItems = (items: ResolvedItem[]) => {
  const groups: {
    key: string;
    name: string | null;
    weight: string | null;
    items: ResolvedItem[];
  }[] = [];
  for (const item of items) {
    const key = item.group?.key ?? '_';
    let group = groups.find((g) => g.key === key);
    if (!group) {
      group = {
        key,
        name: item.group?.name ?? null,
        weight: item.group?.weightLabel ?? null,
        items: [],
      };
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
};

/**
 * Tudo de nota de uma matéria: o que veio do Moodle, as notas que a pessoa pôs à mão
 * (só no aparelho, até o professor lançar), a simulação e, quando o Moodle não tem as
 * avaliações, a estrutura própria com as sugestões da turma.
 */
export const SubjectGrades = () => {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const isFocused = useIsFocused();
  const posthog = usePostHog();
  const { confirm } = useActionSheet();
  const toast = useToast();
  const brand = useBrand();
  const sheetRef = useRef<GradeEditSheetHandle>(null);
  const subjects = useEnvironmentStore((s) => s.subjects);
  const subject = subjects?.find((s) => s.id === id);
  const tokenExpired = useMoodleStore((s) => s.tokenExpired);
  const { totalAbsences, maxAbsences, totalClasses } = useSubjectAbsence(id ?? '');
  // Acima do limite de faltas a nota não decide sozinha e não tem recuperação.
  const overAbsenceLimit = totalClasses > 0 && totalAbsences > maxAbsences;

  const [simulating, setSimulating] = useState(false);
  const [overrides, setOverrides] = useState<Record<string, number>>({});
  const { key, plan, moodle, courseLink, isConnected, resolved } = useSubjectGrades(
    id ?? '',
    simulating ? overrides : undefined
  );
  const store = useGradePlanStore;

  useEffect(() => {
    if (isFocused && subjects && !subject && router.canGoBack()) router.back();
  }, [isFocused, subjects, subject, router]);

  useEffect(() => {
    if (isFocused && subject?.id && isConnected) syncMoodleSubjectDetails(subject.id);
  }, [isFocused, subject?.id, isConnected]);

  const groups = useMemo(() => groupItems(resolved.items), [resolved.items]);

  // Pesos já normalizados e notas de verdade: base pra perguntar "quanto preciso aqui?".
  const entries = useMemo(
    () => resolved.items.map((i) => ({ key: i.key, weight: i.weightPct, grade10: i.grade10 })),
    [resolved.items]
  );
  /** Mínimo em cada avaliação em aberto, com o que já foi simulado nas outras. */
  const neededWithout = useCallback(
    (itemKey?: string) => {
      const rest = { ...overrides };
      if (itemKey) delete rest[itemKey];
      return simulateGrades(entries, { overrides: rest });
    },
    [entries, overrides]
  );

  const openItem = useCallback(
    (item: ResolvedItem) => {
      if (simulating) {
        if (item.grade10 !== null) return;
        Haptics.selectionAsync();
        const base = neededWithout(item.key);
        if (!base.impossible) {
          sheetRef.current?.open(
            item,
            'simulate',
            overrides[item.key] ?? null,
            base.alreadyPassed ? null : base.neededOnRemaining
          );
          return;
        }
        // Sem chance de 6,0: o atalho vira o mínimo pra ir pra recuperação (média 2,75).
        const openWeight = resolved.items
          .filter(
            (i) =>
              i.grade10 === null &&
              i.weightPct > 0 &&
              (i.key === item.key || overrides[i.key] === undefined)
          )
          .reduce((acc, i) => acc + i.weightPct, 0);
        const forRecovery =
          openWeight > 0 && !overAbsenceLimit
            ? ((RECOVERY_MIN - 0.25) * 100 - base.earnedPoints * 100) / openWeight
            : null;
        sheetRef.current?.open(
          item,
          'simulate',
          overrides[item.key] ?? null,
          forRecovery !== null && forRecovery > 0 ? forRecovery : null,
          t('grades.forRecovery')
        );
        return;
      }
      if (!item.editable) return;
      Haptics.selectionAsync();
      sheetRef.current?.open(item, 'real', item.source === 'manual' ? item.value : null);
    },
    [neededWithout, overAbsenceLimit, overrides, resolved.items, simulating, t]
  );

  const save = useCallback(
    (item: ResolvedItem, mode: GradeEditMode, value: number, max: number) => {
      if (mode === 'simulate') {
        setOverrides((prev) => ({ ...prev, [item.key]: value }));
        return;
      }
      // O sync pode ter trazido a nota do professor enquanto a folha estava aberta.
      const published = moodle?.items.find((i) => i.id === item.moodleItemId);
      const latest = useMoodleStore
        .getState()
        .gradesBySubjectId[subject?.id ?? '']?.items.find((i) => i.id === item.moodleItemId);
      if (
        item.moodleItemId !== undefined &&
        [published, latest].some((i) => i && i.graderaw !== null && i.graderaw !== undefined)
      ) {
        toast.show({
          message: t('grades.justPublished'),
          icon: 'school-outline',
        });
        return;
      }
      if (resolved.mode === 'custom') {
        store.getState().setCustomGrade(key, item.key, { value, max });
      } else if (item.moodleItemId !== undefined) {
        store.getState().setManualGrade(key, item.moodleItemId, { value, max }, moodle?.courseId);
      }
      posthog.capture('grade_manual_set', { mode: resolved.mode });
    },
    [key, moodle?.courseId, moodle?.items, posthog, resolved.mode, store, subject?.id, t, toast]
  );

  const clear = useCallback(
    (item: ResolvedItem, mode: GradeEditMode) => {
      if (mode === 'simulate') {
        setOverrides((prev) => {
          const { [item.key]: _gone, ...rest } = prev;
          return rest;
        });
        return;
      }
      if (resolved.mode === 'custom') store.getState().setCustomGrade(key, item.key, null);
      else if (item.moodleItemId !== undefined)
        store.getState().clearManualGrade(key, item.moodleItemId);
    },
    [key, resolved.mode, store]
  );

  const editStructure = useCallback(() => {
    if (!subject) return;
    Haptics.selectionAsync();
    router.push({ pathname: '/edit-grade-items', params: { subjectId: subject.id } });
  }, [router, subject]);

  const switchToMoodleWeights = useCallback(async () => {
    const lost = (plan?.items ?? []).filter((i) => i.grade && i.moodleItemId === undefined).length;
    const ok = await confirm({
      title: resolved.moodleHasWeights
        ? t('grades.revert.weightsTitle')
        : t('grades.revert.itemsTitle'),
      message:
        lost > 0 ? t('grades.revert.messageLost', { count: lost }) : t('grades.revert.message'),
      confirmLabel: t('grades.revert.confirm'),
      destructive: lost > 0,
    });
    if (ok) store.getState().revertToMoodle(key);
  }, [confirm, key, plan?.items, resolved.moodleHasWeights, store, t]);

  const adopt = useCallback(
    async (items: { name: string; weight: number }[], schemeId: Id<'gradeSchemes'>) => {
      const withGrades = resolved.items.filter((i) => i.source === 'manual').length;
      if (resolved.mode === 'custom' && withGrades > 0) {
        const ok = await confirm({
          title: t('grades.adopt.title'),
          message: t('grades.adopt.message', { count: withGrades }),
          confirmLabel: t('grades.adopt.confirm'),
          destructive: true,
        });
        if (!ok) return false;
      }
      store.getState().setCustomItems(
        key,
        items.map((item) => ({
          id: newCustomItemId(),
          name: item.name,
          weight: item.weight,
          max: 10,
          grade: null,
        })),
        { courseId: moodle?.courseId, adoptedSchemeId: schemeId }
      );
      return true;
    },
    [confirm, key, moodle?.courseId, resolved.items, resolved.mode, store, t]
  );

  const toggleSimulation = useCallback(() => {
    Haptics.selectionAsync();
    setSimulating((on) => !on);
    setOverrides({});
  }, []);

  /** Põe o mínimo em todas as que faltam simular: o caminho mais curto pro 6,0. */
  const fillMinimum = useCallback(() => {
    const base = neededWithout();
    if (base.neededOnRemaining === null || base.alreadyPassed || base.impossible) return;
    const value = ceilTenth(base.neededOnRemaining);
    Haptics.selectionAsync();
    setOverrides((prev) => {
      const next = { ...prev };
      for (const item of resolved.items) {
        if (item.grade10 === null && item.weightPct > 0 && next[item.key] === undefined)
          next[item.key] = value;
      }
      return next;
    });
  }, [neededWithout, resolved.items]);

  // Vibra quando uma nota simulada faz cruzar o 6,0 (pra cima ou pra baixo). A base é o
  // estado real ao entrar na simulação; limpar não vibra.
  const projected = projectedGrades(resolved);
  const passingNow = simulating
    ? (projected?.sim.alreadyPassed ?? resolved.sim.alreadyPassed)
    : null;
  const lastPassing = useRef<boolean | null>(null);
  useEffect(() => {
    if (passingNow === null) {
      lastPassing.current = null;
      return;
    }
    if (projected && lastPassing.current !== null && lastPassing.current !== passingNow) {
      Haptics.notificationAsync(
        passingNow
          ? Haptics.NotificationFeedbackType.Success
          : Haptics.NotificationFeedbackType.Warning
      );
    }
    lastPassing.current = passingNow;
    // `projected` muda a cada render; o que importa é a passagem pelo corte.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passingNow]);

  // Sem avaliação em aberto (o professor lançou a última no meio): a simulação acaba.
  const openWithWeight = resolved.items.filter((i) => i.grade10 === null && i.weightPct > 0).length;
  useEffect(() => {
    if (simulating && openWithWeight === 0) {
      setSimulating(false);
      setOverrides({});
    }
  }, [simulating, openWithWeight]);

  if (!subject) return null;

  const notices = plan?.notices ?? [];
  const hasItems = resolved.items.length > 0;
  const openCount = openWithWeight;
  const showMoodleTotal =
    resolved.moodleTotal !== null &&
    (resolved.mode !== 'moodle' || resolved.hasManual) &&
    (resolved.partialAverage === null ||
      Math.abs(resolved.moodleTotal - resolved.partialAverage) >= 0.05);

  const projection = resolved.projection;
  // Com o que já foi simulado, quanto falta em cada uma das outras em aberto.
  const remaining = simulating ? neededWithout() : null;
  // Peso exato do que ainda está em aberto (nem nota real nem simulada).
  const openWeight = resolved.items
    .filter((i) => i.grade10 === null && i.weightPct > 0 && overrides[i.key] === undefined)
    .reduce((acc, i) => acc + i.weightPct, 0);
  // Sem chance de 6,0: quanto falta pelo menos pra ir pra recuperação (média 2,75 → 3,0).
  const recoveryHint = (() => {
    if (!remaining || openWeight <= 0 || overAbsenceLimit) return null;
    const needed = ((RECOVERY_MIN - 0.25) * 100 - remaining.earnedPoints * 100) / openWeight;
    if (needed <= 0) return t('grades.hints.recoverySecured');
    return needed <= 10
      ? t('grades.hints.needsForRecovery', { grade: neededDecimal(needed) })
      : null;
  })();
  const openHint =
    !remaining || remaining.remainingWeightPct === 0
      ? null
      : remaining.alreadyPassed
        ? t('grades.hints.anyGradePasses')
        : remaining.impossible || remaining.neededOnRemaining === null
          ? recoveryHint
          : t('grades.hints.needs', { grade: neededDecimal(remaining.neededOnRemaining) });
  const canFillMinimum =
    simulating &&
    remaining !== null &&
    !remaining.alreadyPassed &&
    !remaining.impossible &&
    remaining.neededOnRemaining !== null &&
    resolved.items.some(
      (i) => i.grade10 === null && i.weightPct > 0 && overrides[i.key] === undefined
    );
  const projectionText = !simulating
    ? null
    : !projection
      ? t('grades.simulationHint')
      : projection.remainingWeightPct === 0 && outcomeOf(projection.earnedPoints) === 'recovery'
        ? t('grades.recoveryNote')
        : null;

  const closedInRecovery =
    !overAbsenceLimit &&
    resolved.partialAverage !== null &&
    (resolved.isFinal || (resolved.sim.remainingWeightPct === 0 && openCount === 0)) &&
    outcomeOf(resolved.partialAverage) === 'recovery';
  const listFooter = closedInRecovery
    ? t('grades.recoveryNote')
    : resolved.mode === 'custom' || resolved.isFinal
      ? undefined
      : t('grades.tapToAdd');

  const emptyText = !isConnected
    ? t('grades.empty.notConnected')
    : tokenExpired
      ? t('grades.empty.tokenExpired')
      : !courseLink
        ? t('grades.empty.notFound')
        : t('grades.empty.noItems');

  return (
    <>
      <Stack.Screen
        options={{
          title: subject.code
            ? t('grades.titleWithCode', { code: subject.code })
            : t('grades.title'),
        }}
      />
      <ScrollView
        className="flex-1 bg-background"
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="px-4 pt-3 pb-32"
        {...noCapture}>
        <View className="gap-8">
          <View>
            <View
              className="flex-row overflow-hidden rounded-xl bg-card"
              style={{ borderCurve: 'continuous' }}>
              <GradeStat
                resolved={simulating && projected ? projected : resolved}
                overAbsenceLimit={overAbsenceLimit}
                label={simulating ? t('grades.simulation') : undefined}
              />
            </View>
            {showMoodleTotal ? (
              <Text className="mt-2 px-4 text-[13px] leading-[18px] text-muted-foreground">
                {t(
                  resolved.hasManual ? 'grades.moodleAverageWithoutYours' : 'grades.moodleAverage',
                  {
                    grade: decimal(resolved.moodleTotal!),
                  }
                )}
              </Text>
            ) : null}
            {simulating ? (
              <View className="mt-3 flex-row flex-wrap items-center gap-2 px-1">
                {canFillMinimum ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={fillMinimum}
                    className="rounded-full px-4 py-2 active:opacity-70"
                    style={{ backgroundColor: brand.tint }}>
                    <Text
                      className="text-[15px] font-medium"
                      style={{ color: brand.ink, ...tabular }}>
                      {t('grades.fillWith', {
                        grade: decimal(ceilTenth(remaining!.neededOnRemaining!)),
                      })}
                    </Text>
                  </Pressable>
                ) : null}
                {projected ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('grades.clearSimulatedA11y')}
                    onPress={() => {
                      Haptics.selectionAsync();
                      setOverrides({});
                    }}
                    className="rounded-full bg-foreground/5 px-4 py-2 active:bg-foreground/10">
                    <Text className="text-[15px]">{t('grades.clear')}</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  onPress={toggleSimulation}
                  className="rounded-full bg-foreground/5 px-4 py-2 active:bg-foreground/10">
                  <Text className="text-[15px]">{t('grades.exitSimulation')}</Text>
                </Pressable>
              </View>
            ) : null}
          </View>

          {notices.length > 0 ? (
            <View className="gap-2">
              {notices.map((notice) => (
                <View
                  key={notice.id}
                  className="flex-row items-start gap-3 rounded-xl bg-card px-4 py-3"
                  style={{ borderCurve: 'continuous' }}>
                  <Text className="flex-1 text-[15px] leading-5">
                    {t('grades.notice', {
                      name: notice.itemName || t('grades.itemFallback'),
                      moodle: decimal(notice.moodle10),
                      manual: decimal(notice.manual10),
                    })}
                  </Text>
                  <Pressable
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel={t('grades.dismissNotice')}
                    onPress={() => store.getState().dismissNotice(key, notice.id)}
                    className="active:opacity-60">
                    <Text className="text-[15px] text-muted-foreground">{t('common.ok')}</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          ) : null}

          {hasItems ? (
            <View>
              <SectionHeader
                className="px-1"
                title={t('grades.items')}
                detail={
                  resolved.isFinal
                    ? t('grades.itemsClosed')
                    : simulating
                      ? t('grades.itemsSimulating')
                      : undefined
                }
                action={
                  !simulating && openCount > 0 && !resolved.isFinal
                    ? t('grades.simulate')
                    : undefined
                }
                onAction={toggleSimulation}
              />
              <View className="gap-4">
                {groups.map((group, index) => (
                  <Group
                    key={group.key}
                    footer={
                      index === groups.length - 1
                        ? (projectionText ?? (simulating ? undefined : listFooter))
                        : undefined
                    }>
                    {[
                      ...(index === 0
                        ? [<GradeComposition key="chart" resolved={resolved} />]
                        : []),
                      ...(group.name || group.key === 'root'
                        ? [
                            <View key="label" className="px-4 pt-3 pb-1">
                              <Text className="text-[13px] text-muted-foreground">
                                {[
                                  group.key === 'root'
                                    ? t('grades.items')
                                    : moodleGroupName(group.name ?? '', group.key),
                                  group.weight,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </Text>
                            </View>,
                          ]
                        : []),
                      ...group.items.map((item) => {
                        // Peso 0 não muda a média: nada pra simular nela.
                        const tappable = simulating
                          ? item.grade10 === null && item.weightPct > 0
                          : item.editable;
                        return (
                          <Row
                            key={item.key}
                            title={item.name || t('grades.itemFallback')}
                            subtitle={itemSubtitle(
                              t,
                              item,
                              simulating &&
                                item.grade10 === null &&
                                item.simulated10 === null &&
                                item.weightPct > 0
                                ? openHint
                                : null
                            )}
                            onPress={tappable ? () => openItem(item) : undefined}
                            accessory={
                              <Text
                                className={
                                  item.simulated10 !== null
                                    ? 'text-[15px] text-muted-foreground italic'
                                    : item.value === null
                                      ? 'text-[15px] text-muted-foreground'
                                      : 'text-[15px] font-medium text-foreground'
                                }
                                style={tabular}>
                                {itemValueLabel(item)}
                              </Text>
                            }>
                            {item.feedback && !simulating ? (
                              <Text
                                className="mt-1 text-[13px] leading-[18px] text-foreground/80"
                                selectable>
                                {`“${item.feedback}”`}
                              </Text>
                            ) : null}
                          </Row>
                        );
                      }),
                    ]}
                  </Group>
                ))}
              </View>
            </View>
          ) : (
            <View>
              <SectionHeader className="px-1" title={t('grades.items')} />
              <Group>
                <View className="px-4 py-3">
                  <Text className="text-[15px] leading-5">{emptyText}</Text>
                </View>
                <Row title={t('grades.buildItems')} tint onPress={editStructure} />
              </Group>
            </View>
          )}

          {/* Sem pesos no Moodle: o que a turma montou ajuda (também pra trocar depois). */}
          {!resolved.moodleHasWeights && !simulating ? (
            <ClassSuggestions subject={subject} onUse={adopt} />
          ) : null}

          {hasItems && !simulating ? (
            <View className="gap-4">
              <Group>
                {openCount > 0 && !resolved.isFinal ? (
                  <Row title={t('grades.simulateGrades')} tint onPress={toggleSimulation} />
                ) : null}
                <Row title={t('grades.editItemsAndWeights')} tint onPress={editStructure} />
                {resolved.mode === 'custom' && resolved.moodleItemCount > 0 ? (
                  <Row
                    title={
                      resolved.moodleHasWeights
                        ? t('grades.useMoodleWeights')
                        : t('grades.useMoodleItems')
                    }
                    tint
                    onPress={switchToMoodleWeights}
                  />
                ) : null}
              </Group>
              {resolved.mode === 'custom' && !resolved.moodleHasWeights && plan ? (
                <ShareSchemeRow subject={subject} items={plan.items} />
              ) : null}
            </View>
          ) : null}
        </View>
      </ScrollView>

      <GradeEditSheet ref={sheetRef} onSave={save} onClear={clear} />
    </>
  );
};
