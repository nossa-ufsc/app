import { useRef, useState } from 'react';
import { View, Pressable, Alert, Switch, ScrollView, TextInput, Platform } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { Ionicons } from '@expo/vector-icons';
import * as DropdownMenu from 'zeego/dropdown-menu';
import { useTranslation } from 'react-i18next';
import { usePostHog } from 'posthog-react-native';
import * as Haptics from 'expo-haptics';
import { useAction, useConvexAuth, useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { communityErrorMessage, moderationMessage } from '@/features/community/utils/community';
import { startOfToday } from '@/features/community/components/class-deadlines';
import { ClassShareCard, findClassMatch, type ClassIntent } from '../components/class-share-card';
import { CalendarColor, CalendarItem } from '@/types';
import { Text } from '@/ui/text';
import { useToast } from '@/ui/toast';
import { Container } from '@/ui/container';
import { DatePicker } from '@/ui/date-picker';
import { HeaderTextButton, plainHeaderItem } from '@/ui/header-text-button';
import { useColorScheme } from '@/utils/use-color-scheme';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { getActiveSubjects } from '@/utils/subjects';
import { getDateLocale } from '@/utils/i18n/get-date-locale';
import { useCalendar } from '../hooks/use-calendar';
import { useCalendarColorPrefs } from '../hooks/use-calendar-colors';
import { getKindDefaultColor } from '../utils/calendar-colors';
import { ColorSwatchPicker, useColorName } from '../components/color-swatch-picker';
import { useGuidelinesGate } from '@/features/community/hooks/use-guidelines-gate';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Params da rota `/calendar-item`:
 * - `itemId`: edita um item existente (título vira "Salvar" + botão de excluir).
 * - `subjectId`: fixa a disciplina (esconde o seletor) ao criar a partir dos detalhes dela.
 * - `date`: data inicial (ISO) ao criar a partir do calendário.
 */
export type CalendarItemParams = {
  itemId?: string;
  subjectId?: string;
  date?: string;
};

export const CalendarItemScreen = () => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const { itemId, subjectId, date: dateParam } = useLocalSearchParams<CalendarItemParams>();
  const allSubjects = useEnvironmentStore((state) => state.subjects) ?? [];
  const { items, addItem, updateItem, removeItem, restoreItem } = useCalendar();
  const toast = useToast();
  const posthog = usePostHog();

  const initialItem = itemId ? items.find((item) => item.id === itemId) : undefined;
  const initialSubject = subjectId ? allSubjects.find((s) => s.id === subjectId) : undefined;
  const subjects = getActiveSubjects(allSubjects);

  const ITEM_TYPES: { label: string; value: CalendarItem['type'] }[] = [
    { label: t('calendarItemSheet.types.exam'), value: 'exam' },
    { label: t('calendarItemSheet.types.task'), value: 'task' },
    { label: t('calendarItemSheet.types.assignment'), value: 'assignment' },
  ];

  const [title, setTitle] = useState(initialItem?.title ?? '');
  const [description, setDescription] = useState(initialItem?.description ?? '');
  const [date, setDate] = useState(() =>
    initialItem ? new Date(initialItem.date) : dateParam ? new Date(dateParam) : new Date()
  );
  const [subject, setSubject] = useState(initialItem?.subject ?? initialSubject ?? subjects[0]);
  const [type, setType] = useState<CalendarItem['type']>(initialItem?.type ?? 'exam');
  const [color, setColor] = useState<CalendarColor | undefined>(initialItem?.color);
  const colorPrefs = useCalendarColorPrefs();
  const setCalendarTypeColor = useEnvironmentStore((state) => state.setCalendarTypeColor);
  const colorName = useColorName();
  const kindDefaultColor = getKindDefaultColor(type, colorPrefs);
  const canSetAsDefault = color !== undefined && color !== kindDefaultColor;

  const handleSetAsDefault = () => {
    if (!color) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCalendarTypeColor(type, color);
    // O item passa a seguir o padrão, que agora é essa cor.
    setColor(undefined);
  };
  const [notificationEnabled, setNotificationEnabled] = useState(
    initialItem?.notificationEnabled ?? false
  );
  const [notificationDateManuallySet, setNotificationDateManuallySet] = useState(
    Boolean(initialItem?.notificationDate)
  );
  const [notificationDate, setNotificationDate] = useState(() =>
    initialItem?.notificationDate
      ? new Date(initialItem.notificationDate)
      : new Date(date.getTime() - ONE_DAY_MS)
  );

  // Turma da matéria (só ao criar): busca apenas a contagem + próximas datas, sem baixar colegas.
  const { isAuthenticated } = useConvexAuth();
  const [fromToday] = useState(() => startOfToday().toISOString());
  const classroom = useQuery(
    api.classrooms.getClassroomSummary,
    !initialItem && subject && isAuthenticated
      ? { subjectCode: subject.code, previewLimit: 0 }
      : 'skip'
  );
  const upcomingDeadlines = useQuery(
    api.classrooms.listUpcomingDeadlines,
    !initialItem && subject && isAuthenticated
      ? { subjectCode: subject.code, from: fromToday, limit: 30 }
      : 'skip'
  );
  const shareDeadline = useAction(api.classrooms.shareDeadline);
  const ensureGuidelines = useGuidelinesGate();
  const toggleConfirmation = useMutation(api.classrooms.toggleDeadlineConfirmation);
  const [classIntent, setClassIntent] = useState<ClassIntent>({ kind: 'none' });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const classDeadlines = upcomingDeadlines?.items ?? [];
  const classMatch =
    classIntent.kind === 'link' ? undefined : findClassMatch(classDeadlines, date, type);

  const selectedType = ITEM_TYPES.find((itemType) => itemType.value === type);
  const canSubmit = !!title && !!subject && !isSubmitting;

  // Fechar o seletor do Android também chama onChange ('dismissed'): só 'set' conta.
  const handleDateChange = (event: DateTimePickerEvent, selectedDate?: Date) => {
    if (event.type !== 'set' || !selectedDate) return;
    setDate(selectedDate);
    if (!notificationDateManuallySet) {
      setNotificationDate(new Date(selectedDate.getTime() - ONE_DAY_MS));
    }
  };

  const handleNotificationDateChange = (event: DateTimePickerEvent, selectedDate?: Date) => {
    if (event.type !== 'set' || !selectedDate) return;
    setNotificationDate(selectedDate);
    setNotificationDateManuallySet(true);
  };

  /** Publica ou confirma na turma. Devolve `false` se a pessoa deve continuar no formulário. */
  const syncWithClass = async () => {
    if (!subject || !classroom) return true;
    try {
      if (classIntent.kind === 'link') {
        if (classIntent.confirm && !classIntent.deadline.confirmedByMe) {
          await toggleConfirmation({ deadlineId: classIntent.deadline._id });
        }
        return true;
      }
      if (classIntent.kind === 'share') {
        // Primeira publicação neste aparelho: regras antes de compartilhar com a turma.
        if (!(await ensureGuidelines())) return false;
        const result = await shareDeadline({
          subjectCode: subject.code,
          title: title.trim(),
          type,
          date: date.toISOString(),
          description: description.trim() || undefined,
        });
        if (!result.ok) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          return await askSaveOnlyMine(moderationMessage(t, result.moderation));
        }
        posthog.capture('deadline_shared');
      }
      return true;
    } catch (error) {
      return await askSaveOnlyMine(communityErrorMessage(t, error));
    }
  };

  /** A turma recusou: salvar só na agenda ou voltar e ajustar. */
  const askSaveOnlyMine = (message: string) =>
    new Promise<boolean>((resolve) =>
      Alert.alert(t('shareDeadline.notShared'), message, [
        { text: t('calendarItemSheet.class.edit'), style: 'cancel', onPress: () => resolve(false) },
        { text: t('calendarItemSheet.class.saveOnlyMine'), onPress: () => resolve(true) },
      ])
    );

  const handleSubmit = async () => {
    // `canSubmit` só muda no próximo render; a ref segura o segundo toque rápido.
    if (!canSubmit || submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);
    const proceed = await syncWithClass();
    if (!proceed) {
      submittingRef.current = false;
      setIsSubmitting(false);
      return;
    }

    const itemData = {
      title,
      description,
      date,
      type,
      color,
      subject,
      notificationEnabled,
      notificationDate: notificationEnabled ? notificationDate : undefined,
    };

    const { reminderFailed } = initialItem
      ? await updateItem(initialItem.id, itemData)
      : await addItem(itemData);
    if (!initialItem) posthog.capture('calendar_item_added', { type, source: 'manual' });

    router.back();
    if (reminderFailed) {
      toast.show({
        message: t('calendarItemSheet.reminderFailed'),
        icon: 'notifications-off-outline',
      });
    }
  };

  const handleRemove = () => {
    if (!initialItem) return;
    const removed = initialItem;
    removeItem(removed.id);
    router.back();
    toast.undoable({
      message: t('calendarItemSheet.deleted'),
      undo: () => restoreItem(removed),
    });
  };

  const inputStyle = { backgroundColor: colors.card, color: colors.foreground };

  const cancelButton = (
    <HeaderTextButton label={t('common.cancel')} onPress={() => router.back()} destructive />
  );
  const submitButton = (
    <HeaderTextButton
      label={initialItem ? t('common.save') : t('common.add')}
      onPress={handleSubmit}
      disabled={!canSubmit}
      isLoading={isSubmitting}
    />
  );
  const typeSelector = (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger>
        <Pressable className="flex-row items-center gap-1.5" hitSlop={8}>
          <Text className="text-[17px] font-semibold">{selectedType?.label}</Text>
          <View className="opacity-70">
            <Ionicons name="chevron-down" size={18} color={colors.foreground} />
          </View>
        </Pressable>
      </DropdownMenu.Trigger>
      <DropdownMenu.Content>
        {ITEM_TYPES.map((itemType) => (
          <DropdownMenu.CheckboxItem
            key={itemType.value}
            value={type === itemType.value}
            onValueChange={() => setType(itemType.value)}>
            <DropdownMenu.ItemIndicator />
            <DropdownMenu.ItemTitle>{itemType.label}</DropdownMenu.ItemTitle>
          </DropdownMenu.CheckboxItem>
        ))}
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: selectedType?.label ?? '',
          headerTitle: () => typeSelector,
          headerLeft: () => cancelButton,
          headerRight: () => submitButton,
          unstable_headerLeftItems: () => plainHeaderItem(cancelButton),
          unstable_headerRightItems: () => plainHeaderItem(submitButton),
        }}
      />
      <Container>
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          className="flex-1 px-4"
          contentContainerClassName="py-4 pb-10"
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          automaticallyAdjustKeyboardInsets
          showsVerticalScrollIndicator={false}>
          <View className="mb-4">
            <TextInput
              placeholder={t('calendarItemSheet.titlePlaceholder')}
              value={title}
              onChangeText={setTitle}
              className="rounded-xl px-4 py-3 text-[17px]"
              style={inputStyle}
              placeholderTextColor={colors.grey3}
              returnKeyType="next"
            />
          </View>

          <View className="mb-4">
            <TextInput
              placeholder={t('calendarItemSheet.descriptionPlaceholder')}
              value={description}
              onChangeText={setDescription}
              multiline
              numberOfLines={3}
              className="h-[100px] rounded-xl px-4 py-3 text-[17px]"
              style={inputStyle}
              placeholderTextColor={colors.grey3}
              textAlignVertical="top"
            />
          </View>

          <View className="mb-4">
            <View
              style={{ backgroundColor: colors.card }}
              className="flex-row items-center justify-between rounded-xl px-4 py-3">
              <Text className="text-[17px] text-foreground">{t('calendarItemSheet.date')}</Text>
              <DatePicker
                locale={getDateLocale()}
                mode="datetime"
                onChange={handleDateChange}
                value={date}
                minuteInterval={5}
              />
            </View>
          </View>

          <View
            style={{ backgroundColor: colors.card }}
            className="mb-4 flex flex-col rounded-xl px-4 py-3">
            <View
              style={{ paddingBottom: notificationEnabled ? 12 : 0 }}
              className="flex-row items-center justify-between">
              <Text className="text-[17px] text-foreground">
                {t('calendarItemSheet.notification')}
              </Text>
              <Switch
                value={notificationEnabled}
                onValueChange={setNotificationEnabled}
                trackColor={{ false: colors.grey2, true: colors.primary }}
              />
            </View>
            {notificationEnabled && (
              <View className="flex-row items-center justify-between rounded-xl border-t border-gray-200 pt-3 dark:border-gray-600">
                <Text className="text-[17px] text-foreground">
                  {t('calendarItemSheet.notificationTime')}
                </Text>
                <DatePicker
                  locale={getDateLocale()}
                  mode="datetime"
                  onChange={handleNotificationDateChange}
                  value={notificationDate}
                  minuteInterval={5}
                />
              </View>
            )}
          </View>

          <View style={{ backgroundColor: colors.card }} className="mb-4 rounded-xl py-3">
            <View className="flex-row items-center justify-between px-4">
              <Text className="text-[17px] text-foreground">{t('calendarItemSheet.color')}</Text>
              <Text variant="subhead" color="tertiary">
                {colorName(color)}
              </Text>
            </View>
            <ColorSwatchPicker
              layout="row"
              className="mt-3"
              value={color}
              defaultColor={kindDefaultColor}
              onChange={setColor}
            />
            {canSetAsDefault && (
              <Pressable
                accessibilityRole="button"
                onPress={handleSetAsDefault}
                className="mt-3 border-t border-gray-400/20 px-4 pt-3 active:opacity-50 dark:border-gray-200/10">
                <Text variant="subhead" color="primary">
                  {t(`calendarColors.setAsDefault.${type}`)}
                </Text>
              </Pressable>
            )}
          </View>

          {!initialSubject && (
            <View className="mb-4">
              <View style={{ backgroundColor: colors.card }} className="overflow-hidden rounded-xl">
                <DropdownMenu.Root>
                  <DropdownMenu.Trigger>
                    <Pressable className="flex-row items-center justify-between px-4 py-3">
                      <Text className="flex-1 text-[17px] text-foreground" numberOfLines={1}>
                        {subject ? subject.name : t('calendarItemSheet.selectSubject')}
                      </Text>
                      <Ionicons name="chevron-down" size={20} color={colors.grey3} />
                    </Pressable>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Content>
                    {subjects.map((s) => (
                      <DropdownMenu.CheckboxItem
                        key={s.id}
                        value={s.id === subject?.id}
                        onValueChange={() => {
                          setSubject(s);
                          setClassIntent({ kind: 'none' });
                        }}>
                        <DropdownMenu.ItemIndicator />
                        <DropdownMenu.ItemTitle>{s.name}</DropdownMenu.ItemTitle>
                      </DropdownMenu.CheckboxItem>
                    ))}
                  </DropdownMenu.Content>
                </DropdownMenu.Root>
              </View>
            </View>
          )}

          {classroom && !initialItem ? (
            <ClassShareCard
              classroom={classroom}
              intent={classIntent}
              match={classMatch}
              onChange={setClassIntent}
            />
          ) : null}

          {initialItem && (
            <Pressable
              onPress={handleRemove}
              className="mb-4 flex-row items-center justify-center rounded-xl px-4 py-3"
              style={{ backgroundColor: colors.card }}>
              <Ionicons name="trash-outline" size={22} color="#FF3B30" />
              <Text className="ml-2 text-[17px] text-[#FF3B30]">{t('common.delete')}</Text>
            </Pressable>
          )}
          {Platform.OS === 'ios' && <View className="h-4" />}
        </ScrollView>
      </Container>
    </>
  );
};
