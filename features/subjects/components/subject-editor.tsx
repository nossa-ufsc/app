import { Pressable, Switch, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useActionSheet } from '@/ui/action-sheet';
import { useTranslation } from 'react-i18next';

import { Text } from '@/ui/text';
import { Group, GroupLabel, Row } from '@/ui/grouped-list';
import { Subject, SubjectTime } from '@/types';
import { formatSubjectLabel } from '@/utils/subjects';
import { minutesToTime, timeToMinutes } from '@/utils/time-mapping';
import { useColorScheme } from '@/utils/use-color-scheme';
import { TimeField } from './time-field';

type SubjectFields = Partial<Pick<Subject, 'name' | 'code' | 'classGroup'>>;

const tabular = { fontVariant: ['tabular-nums'] as const };

/** Linha com rótulo à esquerda e um controle à direita. */
const FieldRow = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <View className="min-h-11 flex-row items-center gap-3 px-4 py-1.5">
    <Text className="flex-1 text-[17px]">{label}</Text>
    {children}
  </View>
);

/** Campo de texto que ocupa a linha inteira, para nome, código e turma. */
const InputRow = ({
  value,
  placeholder,
  onChangeText,
  characters,
  autoFocus,
}: {
  value: string;
  placeholder: string;
  onChangeText: (text: string) => void;
  characters?: boolean;
  autoFocus?: boolean;
}) => {
  const { colors } = useColorScheme();
  return (
    <TextInput
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={colors.grey2}
      autoCapitalize={characters ? 'characters' : 'sentences'}
      autoFocus={autoFocus}
      className="min-h-11 px-4 py-3 text-[17px] text-foreground"
    />
  );
};

/**
 * Formulário de uma disciplina em listas agrupadas: identificação, se aparece
 * na agenda, um grupo por horário e, no fim, excluir.
 */
export const SubjectEditor = ({
  subject,
  isNew,
  conflictingSlotIndices,
  onToggleIgnored,
  onUpdateField,
  onAddSlot,
  onRemoveSlot,
  onUpdateSlot,
  onDelete,
}: {
  subject: Subject;
  isNew?: boolean;
  conflictingSlotIndices: number[];
  onToggleIgnored: () => void;
  onUpdateField: (patch: SubjectFields) => void;
  onAddSlot: () => void;
  onRemoveSlot: (slotIndex: number) => void;
  onUpdateSlot: (slotIndex: number, patch: Partial<SubjectTime>) => void;
  onDelete: () => void;
}) => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const { show: showActionSheet } = useActionSheet();

  const weekdaysFull = t('common.weekdaysFull', { returnObjects: true }) as string[];
  const weekDays = [1, 2, 3, 4, 5, 6];

  const pickWeekDay = (slotIndex: number) => {
    const current = subject.schedule[slotIndex]?.weekDay;
    showActionSheet({
      title: t('subjects.weekdayPickerTitle'),
      actions: weekDays.map((day) => ({
        label: weekdaysFull[day],
        selected: current === day,
        onPress: () => {
          Haptics.selectionAsync();
          onUpdateSlot(slotIndex, { weekDay: day });
        },
      })),
    });
  };

  const stepClassCount = (slotIndex: number, current: number, delta: number) => {
    const next = Math.max(1, Math.min(10, current + delta));
    if (next === current) return;
    Haptics.selectionAsync();
    onUpdateSlot(slotIndex, { classCount: next });
  };

  return (
    <View className="gap-8">
      {subject.manual ? (
        <Group>
          <InputRow
            value={subject.name}
            placeholder={t('subjects.namePlaceholder')}
            onChangeText={(name) => onUpdateField({ name })}
            autoFocus={isNew}
          />
          <InputRow
            value={subject.code}
            placeholder={t('subjects.codePlaceholder')}
            onChangeText={(code) => onUpdateField({ code })}
            characters
          />
          <InputRow
            value={subject.classGroup}
            placeholder={t('subjects.classGroupPlaceholder')}
            onChangeText={(classGroup) => onUpdateField({ classGroup })}
            characters
          />
        </Group>
      ) : (
        <View className="px-1">
          <Text className="text-[28px] font-semibold leading-[34px]">{subject.name}</Text>
          <Text className="mt-1 text-[15px] text-muted-foreground">
            {formatSubjectLabel(subject, t)}
          </Text>
        </View>
      )}

      <Group footer={t('subjects.showInAgendaFooter')}>
        <FieldRow label={t('subjects.showInAgenda')}>
          <Switch
            trackColor={{ true: colors.primary }}
            value={!subject.ignored}
            onValueChange={() => {
              Haptics.selectionAsync();
              onToggleIgnored();
            }}
          />
        </FieldRow>
      </Group>

      {subject.ignored ? null : (
        <>
          {subject.schedule.map((slot, index) => {
            const conflicting = conflictingSlotIndices.includes(index);
            return (
              <View key={index}>
                <GroupLabel
                  title={t('subjects.slotTitle', { index: index + 1 })}
                  action={t('subjects.remove')}
                  actionColor={colors.destructive}
                  onAction={() => {
                    Haptics.selectionAsync();
                    onRemoveSlot(index);
                  }}
                />
                <Group>
                  <Row
                    title={t('subjects.weekday')}
                    value={weekdaysFull[slot.weekDay] ?? '—'}
                    onPress={() => pickWeekDay(index)}
                    chevron
                  />
                  <FieldRow label={t('subjects.start')}>
                    <TimeField
                      value={slot.startTime}
                      onChange={(startTime) => onUpdateSlot(index, { startTime })}
                    />
                  </FieldRow>
                  <FieldRow label={t('subjects.end')}>
                    <TimeField
                      value={slot.endTime}
                      /* O mínimo do iOS é inclusivo: +1 min para o fim não igualar o início. */
                      minimumTime={minutesToTime(timeToMinutes(slot.startTime) + 1)}
                      onChange={(endTime) => onUpdateSlot(index, { endTime })}
                    />
                  </FieldRow>
                  <FieldRow label={t('subjects.room')}>
                    <TextInput
                      value={slot.room}
                      onChangeText={(room) => onUpdateSlot(index, { room })}
                      placeholder={t('subjects.roomPlaceholder')}
                      placeholderTextColor={colors.grey2}
                      autoCapitalize="characters"
                      className="min-w-[120px] py-1.5 text-right text-[17px] text-muted-foreground"
                    />
                  </FieldRow>
                  {subject.manual ? (
                    <FieldRow label={t('subjects.classCountLabel')}>
                      <View className="flex-row items-center gap-4">
                        <Pressable
                          hitSlop={8}
                          accessibilityLabel="-"
                          onPress={() => stepClassCount(index, slot.classCount ?? 1, -1)}
                          className="active:opacity-50">
                          <Ionicons name="remove-circle-outline" size={24} color={colors.grey} />
                        </Pressable>
                        <Text className="min-w-[16px] text-center text-[17px]" style={tabular}>
                          {slot.classCount ?? 1}
                        </Text>
                        <Pressable
                          hitSlop={8}
                          accessibilityLabel="+"
                          onPress={() => stepClassCount(index, slot.classCount ?? 1, 1)}
                          className="active:opacity-50">
                          <Ionicons name="add-circle-outline" size={24} color={colors.grey} />
                        </Pressable>
                      </View>
                    </FieldRow>
                  ) : null}
                </Group>
                {conflicting ? (
                  <Text
                    className="mt-2 px-4 text-[13px] leading-[18px]"
                    style={{ color: colors.destructive }}>
                    {t('subjects.overlapError')}
                  </Text>
                ) : subject.manual && index === subject.schedule.length - 1 ? (
                  <Text className="mt-2 px-4 text-[13px] leading-[18px] text-muted-foreground">
                    {t('subjects.classCountHint')}
                  </Text>
                ) : null}
              </View>
            );
          })}

          <Group>
            <Row
              title={t('subjects.addTime')}
              tint
              onPress={() => {
                Haptics.selectionAsync();
                onAddSlot();
              }}
            />
          </Group>
        </>
      )}

      {isNew ? null : (
        <Group>
          <Pressable
            onPress={onDelete}
            className="active:bg-foreground/5 min-h-11 items-center justify-center px-4 py-3">
            <Text className="text-[17px]" style={{ color: colors.destructive }}>
              {t('subjects.deleteSubjectTitle')}
            </Text>
          </Pressable>
        </Group>
      )}
    </View>
  );
};
