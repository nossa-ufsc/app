import { useMemo, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import { usePostHog } from 'posthog-react-native';

import { Text } from '@/ui/text';
import { HeaderTextButton, plainHeaderItem } from '@/ui/header-text-button';
import { useMoodleStore } from '@/features/moodle/hooks/use-moodle-store';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useBrand } from '@/theme/brand';
import { useConfirmDiscard } from '@/utils/use-confirm-discard';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import type { CustomItem, ManualGrade } from '../types';
import { newCustomItemId, useGradePlanStore } from '../hooks/use-grade-plan-store';
import { useSubjectGrades } from '../hooks/use-subject-grades';
import { seedCustomItems } from '../utils/resolve-grades';
import { decimal, noCapture, parseGradeInput, plainNumber } from '../utils/format';

const MAX_ITEMS = 20;
const NAME_MAX = 80;
const WEIGHT_MAX = 1000;

type Draft = { id: string; name: string; weight: string; source?: CustomItem };

const toDraft = (item: CustomItem): Draft => ({
  id: item.id,
  name: item.name,
  weight: plainNumber(item.weight),
  source: item,
});

const blank = (): Draft => ({ id: newCustomItemId(), name: '', weight: '' });

/**
 * Avaliações e pesos montados pela pessoa. Abre com o que ela já tinha, ou com as
 * avaliações do Moodle (pesos já calculados e ligadas, pra nota que sair lá continuar
 * entrando), ou vazio quando o Moodle não tem nada.
 */
export const EditGradeItemsScreen = () => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const brand = useBrand();
  const posthog = usePostHog();
  const { subjectId } = useLocalSearchParams<{ subjectId: string }>();
  const subject = useEnvironmentStore((s) => s.subjects?.find((x) => x.id === subjectId));
  const { key, plan, moodle, resolved } = useSubjectGrades(subjectId ?? '');

  const { initial, startedEmpty } = useMemo(() => {
    if (plan?.mode === 'custom' && plan.items.length > 0)
      return { initial: plan.items.map(toDraft), startedEmpty: false };
    if (resolved.mode === 'moodle')
      return {
        initial: seedCustomItems(resolved, newCustomItemId).map(toDraft),
        startedEmpty: false,
      };
    return { initial: [blank(), blank()], startedEmpty: true };
    // Só na abertura: o Moodle sincronizando no meio não pode apagar o que a pessoa digitou.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [drafts, setDrafts] = useState<Draft[]>(initial);

  const parsed = drafts.map((d) => ({ ...d, weightValue: parseGradeInput(d.weight) }));
  const filled = parsed.filter((d) => d.name.trim() || d.weight.trim());
  // Começou em branco: só pergunta se quer descartar quando algo foi escrito.
  const dirty = startedEmpty
    ? filled.length > 0
    : JSON.stringify(drafts) !== JSON.stringify(initial);
  const { cancel, leave } = useConfirmDiscard(dirty);

  const total = filled.reduce((acc, d) => acc + (d.weightValue ?? 0), 0);
  const problem = !subject
    ? t('grades.editItems.errors.subjectGone')
    : filled.length === 0
      ? t('grades.editItems.errors.empty')
      : filled.length > MAX_ITEMS
        ? t('grades.editItems.errors.tooMany', { count: MAX_ITEMS })
        : filled.some((d) => !d.name.trim())
          ? t('grades.editItems.errors.name')
          : filled.some(
                (d) => d.weightValue === null || d.weightValue < 0 || d.weightValue > WEIGHT_MAX
              )
            ? t('grades.editItems.errors.weight', { max: WEIGHT_MAX })
            : total <= 0
              ? t('grades.editItems.errors.noWeight')
              : null;
  const canSave = problem === null;

  const update = (id: string, patch: Partial<Draft>) =>
    setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  const remove = (id: string) => {
    Haptics.selectionAsync();
    setDrafts((prev) => (prev.length > 1 ? prev.filter((d) => d.id !== id) : [blank()]));
  };
  const move = (index: number, delta: number) => {
    Haptics.selectionAsync();
    setDrafts((prev) => {
      const next = [...prev];
      const target = index + delta;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };
  const equalWeights = () => {
    Haptics.selectionAsync();
    // Só nas linhas preenchidas; sem nenhuma, em todas.
    const targets = filled.length > 0 ? new Set(filled.map((d) => d.id)) : null;
    const count = targets ? targets.size : drafts.length;
    const each = plainNumber(Math.round((100 / count) * 100) / 100);
    setDrafts((prev) =>
      prev.map((d) => (!targets || targets.has(d.id) ? { ...d, weight: each } : d))
    );
  };

  /**
   * Nota de agora, não a da abertura: o sync pode ter trazido a nota do professor (e
   * apagado a manual) enquanto o editor estava aberto.
   */
  const liveGrade = (d: Draft): ManualGrade | null => {
    const live = useGradePlanStore.getState().plans[key];
    const linked = d.source?.moodleItemId;
    if (linked !== undefined) {
      const moodleItem = useMoodleStore
        .getState()
        .gradesBySubjectId[subjectId ?? '']?.items.find((i) => i.id === linked);
      if (moodleItem && moodleItem.graderaw !== null && moodleItem.graderaw !== undefined)
        return null;
    }
    if (live?.mode === 'custom') {
      const existing = live.items.find((i) => i.id === d.id);
      if (existing) return existing.grade;
    } else if (linked !== undefined && d.source?.grade) {
      const edit = live?.gradeEdits[linked];
      return edit ? { value: edit.value, max: edit.max, editedAt: edit.editedAt } : null;
    }
    return d.source?.grade ?? null;
  };

  const save = () => {
    if (!canSave) return;
    const items: CustomItem[] = filled.map((d) => ({
      id: d.id,
      name: d.name.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX),
      weight: d.weightValue as number,
      max: d.source?.max ?? 10,
      grade: liveGrade(d),
      moodleItemId: d.source?.moodleItemId,
    }));
    useGradePlanStore.getState().setCustomItems(key, items, { courseId: moodle?.courseId });
    posthog.capture('grade_items_saved', { count: items.length });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    leave();
  };

  const cancelButton = <HeaderTextButton label={t('common.cancel')} onPress={cancel} />;
  const saveButton = (
    <HeaderTextButton label={t('common.save')} onPress={save} disabled={!canSave} />
  );

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen
        options={{
          title: t('grades.editItems.title'),
          headerLeft: () => cancelButton,
          headerRight: () => saveButton,
          unstable_headerLeftItems: () => plainHeaderItem(cancelButton),
          unstable_headerRightItems: () => plainHeaderItem(saveButton),
        }}
      />
      <KeyboardAwareScrollView
        style={{ flex: 1 }}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 64 }}
        bottomOffset={24}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        {...noCapture}>
        {subject ? (
          <Text className="px-1 text-[13px] leading-[18px] text-muted-foreground">
            {subject.name}
          </Text>
        ) : null}

        <View
          className="mt-3 overflow-hidden rounded-xl bg-card"
          style={{ borderCurve: 'continuous' }}>
          {drafts.map((draft, index) => (
            <View key={draft.id}>
              {index > 0 ? <View className="ml-4 h-px bg-border" /> : null}
              <View className="flex-row items-center gap-2 py-1.5 pr-2 pl-4">
                <TextInput
                  value={draft.name}
                  onChangeText={(name) => update(draft.id, { name })}
                  placeholder={t('grades.editItems.itemN', { n: index + 1 })}
                  placeholderTextColor={colors.grey}
                  maxLength={NAME_MAX}
                  accessibilityLabel={t('grades.editItems.nameA11y', { n: index + 1 })}
                  className="flex-1 py-2 text-[17px] text-foreground"
                />
                <View className="flex-row items-center rounded-lg bg-foreground/5 px-2">
                  <TextInput
                    value={draft.weight}
                    onChangeText={(weight) => update(draft.id, { weight })}
                    placeholder="0"
                    placeholderTextColor={colors.grey}
                    keyboardType="decimal-pad"
                    maxLength={6}
                    accessibilityLabel={t('grades.editItems.weightA11y', { n: index + 1 })}
                    className="w-14 py-2 text-right text-[17px] text-foreground"
                    style={{ fontVariant: ['tabular-nums'] }}
                  />
                  <Text className="text-[15px] text-muted-foreground">%</Text>
                </View>
                <Pressable
                  hitSlop={6}
                  disabled={index === 0}
                  onPress={() => move(index, -1)}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: index === 0 }}
                  accessibilityLabel={t('grades.editItems.moveUpA11y', {
                    name: draft.name || t('grades.editItems.itemNLower', { n: index + 1 }),
                  })}
                  className="p-1 active:opacity-50"
                  style={{ opacity: index === 0 ? 0.25 : 1 }}>
                  <Ionicons name="arrow-up" size={18} color={colors.grey} />
                </Pressable>
                <Pressable
                  hitSlop={6}
                  onPress={() => remove(draft.id)}
                  accessibilityRole="button"
                  accessibilityLabel={t('grades.editItems.removeA11y', {
                    name: draft.name || t('grades.editItems.itemNLower', { n: index + 1 }),
                  })}
                  className="p-1 active:opacity-50">
                  <Ionicons name="remove-circle-outline" size={20} color={colors.destructive} />
                </Pressable>
              </View>
              {draft.source?.grade ? (
                <Text className="-mt-1 pb-2 pl-4 text-[12px] text-muted-foreground">
                  {t('grades.editItems.hasGrade')}
                </Text>
              ) : null}
            </View>
          ))}
        </View>

        <View className="mt-3 flex-row items-center justify-between px-1">
          <Pressable
            disabled={drafts.length >= MAX_ITEMS}
            accessibilityRole="button"
            accessibilityState={{ disabled: drafts.length >= MAX_ITEMS }}
            onPress={() => {
              Haptics.selectionAsync();
              setDrafts((prev) => [...prev, blank()]);
            }}
            className="active:opacity-60"
            hitSlop={8}>
            <Text
              className="text-[15px]"
              style={{ color: brand.ink, opacity: drafts.length >= MAX_ITEMS ? 0.4 : 1 }}>
              {t('grades.editItems.add')}
            </Text>
          </Pressable>
          <Pressable
            onPress={equalWeights}
            accessibilityRole="button"
            className="active:opacity-60"
            hitSlop={8}>
            <Text className="text-[15px]" style={{ color: brand.ink }}>
              {t('grades.editItems.equalWeights')}
            </Text>
          </Pressable>
        </View>

        <Text
          className={
            problem && filled.length > 0
              ? 'mt-4 px-1 text-[13px] leading-[18px] text-destructive'
              : 'mt-4 px-1 text-[13px] leading-[18px] text-muted-foreground'
          }>
          {problem ??
            (Math.abs(total - 100) < 0.05
              ? t('grades.editItems.total100')
              : t('grades.editItems.totalOther', { total: decimal(total).replace(',0', '') }))}
        </Text>
      </KeyboardAwareScrollView>
    </View>
  );
};
