import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { BottomSheetModal, BottomSheetTextInput, BottomSheetView } from '@gorhom/bottom-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import { withUniwind } from 'uniwind';

import { Sheet } from '@/ui/bottom-sheet';
import { Button } from '@/ui/button';
import { Text } from '@/ui/text';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useBrand } from '@/theme/brand';
import type { ResolvedItem } from '../types';
import { decimal, noCapture, parseGradeInput, plainNumber, weightLabel } from '../utils/format';

const tabular = { fontVariant: ['tabular-nums' as const] };

const Input = withUniwind(BottomSheetTextInput);

export type GradeEditMode = 'real' | 'simulate';

export interface GradeEditSheetHandle {
  /** `needed`: nota mínima nas que faltam (simulação), vira um atalho. */
  open: (
    item: ResolvedItem,
    mode: GradeEditMode,
    current: number | null,
    needed?: number | null,
    /** Rótulo do atalho ("Mínimo", "Pra recuperação"). */
    neededLabel?: string
  ) => void;
}

const QUICK_GRADES = [5, 6, 7, 8, 9, 10];

/**
 * Folha pra pôr a nota de uma avaliação. No modo real a nota fica salva (só no aparelho)
 * até o professor lançar no Moodle; no modo simulação é só um "e se", que some ao sair.
 */
export const GradeEditSheet = forwardRef<
  GradeEditSheetHandle,
  {
    onSave: (item: ResolvedItem, mode: GradeEditMode, value: number, max: number) => void;
    onClear: (item: ResolvedItem, mode: GradeEditMode) => void;
  }
>(({ onSave, onClear }, ref) => {
  const { t } = useTranslation();
  const sheetRef = useRef<BottomSheetModal>(null);
  const { bottom } = useSafeAreaInsets();
  const { colors } = useColorScheme();
  const brand = useBrand();
  const [item, setItem] = useState<ResolvedItem | null>(null);
  const [mode, setMode] = useState<GradeEditMode>('real');
  const [text, setText] = useState('');
  const [hasValue, setHasValue] = useState(false);
  const [needed, setNeeded] = useState<number | null>(null);
  const [neededLabel, setNeededLabel] = useState(() => t('grades.edit.minimum'));

  useImperativeHandle(ref, () => ({
    open: (next, nextMode, current, nextNeeded, nextLabel) => {
      setNeededLabel(nextLabel ?? t('grades.edit.minimum'));
      setItem(next);
      setMode(nextMode);
      setText(current !== null ? plainNumber(current) : '');
      setHasValue(current !== null);
      // Mínimo arredondado pra cima numa casa, só quando é possível tirar.
      setNeeded(
        nextNeeded !== null && nextNeeded !== undefined && nextNeeded <= 10
          ? Math.ceil(nextNeeded * 10 - 1e-9) / 10
          : null
      );
      sheetRef.current?.present();
    },
  }));

  // Simulação é sempre de 0 a 10; nota real fica na escala da avaliação.
  const max = mode === 'simulate' ? 10 : (item?.max ?? 10);
  const value = parseGradeInput(text);
  const valid = value !== null && value >= 0 && value <= max;

  const close = () => sheetRef.current?.dismiss();
  const save = () => {
    if (!item || !valid || value === null) return;
    Haptics.selectionAsync();
    onSave(item, mode, value, max);
    close();
  };
  const pick = (grade: number) => {
    if (!item) return;
    Haptics.selectionAsync();
    onSave(item, mode, grade, 10);
    close();
  };
  const simulating = mode === 'simulate';

  return (
    // O item fica até o próximo `open`: limpar no `onDismiss` (que chega no fim da animação)
    // apagaria a avaliação seguinte quando a pessoa toca em outra rápido.
    <Sheet
      ref={sheetRef}
      enableDynamicSizing
      keyboardBehavior="interactive"
      android_keyboardInputMode="adjustResize">
      <BottomSheetView style={{ paddingBottom: 16 + bottom }}>
        <View className="px-6 pt-2" {...noCapture}>
          <Text className="text-[22px] leading-7 font-semibold" numberOfLines={2}>
            {item ? item.name || t('grades.itemFallback') : ''}
          </Text>
          {mode === 'simulate' ? null : (
            <Text className="mt-1 text-[15px] leading-5 text-muted-foreground">
              {t('grades.edit.localHint')}
            </Text>
          )}

          {simulating ? (
            <View className="mt-5 flex-row flex-wrap gap-2">
              {needed !== null ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('grades.edit.neededA11y', {
                    label: neededLabel,
                    grade: decimal(needed),
                  })}
                  onPress={() => pick(needed)}
                  className="rounded-full px-4 py-2 active:opacity-70"
                  style={{ backgroundColor: brand.tint }}>
                  <Text
                    className="text-[15px] font-medium"
                    style={{ color: brand.ink, ...tabular }}>
                    {`${neededLabel} ${decimal(needed)}`}
                  </Text>
                </Pressable>
              ) : null}
              {QUICK_GRADES.map((grade) => {
                const selected = hasValue && value === grade;
                return (
                  <Pressable
                    key={grade}
                    accessibilityRole="button"
                    accessibilityLabel={t('grades.edit.simulateGrade', { grade })}
                    accessibilityState={{ selected }}
                    onPress={() => pick(grade)}
                    className="min-w-12 items-center rounded-full px-4 py-2 active:opacity-70"
                    style={{ backgroundColor: selected ? brand.fill : colors.grey5 }}>
                    <Text
                      className="text-[15px]"
                      style={{ ...tabular, color: selected ? '#fff' : undefined }}>
                      {String(grade)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          <View
            className={
              simulating ? 'mt-4 flex-row items-center gap-3' : 'mt-5 flex-row items-center gap-3'
            }>
            <Input
              value={text}
              onChangeText={setText}
              placeholder={simulating ? t('grades.edit.otherGrade') : '0'}
              placeholderTextColor={colors.grey}
              keyboardType="decimal-pad"
              // Na simulação os atalhos vêm primeiro; o teclado só se a pessoa tocar no campo.
              autoFocus={!simulating}
              returnKeyType="done"
              onSubmitEditing={save}
              accessibilityLabel={t('grades.edit.inputA11y', {
                name: item?.name || t('grades.itemFallbackLower'),
                max: plainNumber(max),
              })}
              className="min-w-24 flex-1 rounded-xl bg-foreground/5 px-4 py-3 text-[28px] font-medium text-foreground"
              style={{ fontVariant: ['tabular-nums'] }}
            />
            <Text className="text-[17px] text-muted-foreground">
              {t('grades.edit.ofMax', { max: plainNumber(max) })}
            </Text>
          </View>
          <Text
            className={
              text.trim() && !valid
                ? 'mt-2 text-[13px] leading-[18px] text-destructive'
                : 'mt-2 text-[13px] leading-[18px] text-muted-foreground'
            }>
            {text.trim() && !valid
              ? t('grades.edit.range', { max: plainNumber(max) })
              : item && item.weightPct > 0
                ? t('grades.edit.worth', { weight: weightLabel(item.weightPct) })
                : ' '}
          </Text>

          <Button variant="primary" className="mt-6" disabled={!valid} onPress={save}>
            <Text className="font-medium text-white">
              {mode === 'simulate' ? t('grades.simulate') : t('grades.edit.save')}
            </Text>
          </Button>
          {hasValue && item ? (
            <Button
              variant="plain"
              className="mt-2"
              onPress={() => {
                Haptics.selectionAsync();
                onClear(item, mode);
                close();
              }}>
              <Text className="font-medium text-destructive">
                {mode === 'simulate'
                  ? t('grades.edit.removeSimulation')
                  : t('grades.edit.deleteMine')}
              </Text>
            </Button>
          ) : null}
        </View>
      </BottomSheetView>
    </Sheet>
  );
});
GradeEditSheet.displayName = 'GradeEditSheet';
