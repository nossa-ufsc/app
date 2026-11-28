import { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import type { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import * as Haptics from 'expo-haptics';
import { useAction } from 'convex/react';
import { useTranslation } from 'react-i18next';
import { usePostHog } from 'posthog-react-native';

import { api } from '@/convex/_generated/api';
import { Text } from '@/ui/text';
import { DatePicker } from '@/ui/date-picker';
import { HeaderTextButton } from '@/ui/header-text-button';
import { SegmentedControl } from '@/ui/segmented-control';
import { useColorScheme } from '@/utils/use-color-scheme';
import { getDateLocale } from '@/utils/i18n/get-date-locale';
import { communityErrorMessage, moderationMessage } from '../utils/community';
import { useConfirmDiscard } from '@/utils/use-confirm-discard';
import { useGuidelinesGate } from '../hooks/use-guidelines-gate';

type DeadlineType = 'exam' | 'assignment' | 'task';

const defaultDate = () => {
  const date = new Date();
  date.setDate(date.getDate() + 7);
  date.setHours(8, 0, 0, 0);
  return date;
};

export const ShareDeadlineScreen = () => {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const { subjectCode } = useLocalSearchParams<{ subjectCode: string }>();
  const shareDeadline = useAction(api.classrooms.shareDeadline);
  const posthog = usePostHog();
  const ensureGuidelines = useGuidelinesGate();

  const [type, setType] = useState<DeadlineType>('exam');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState(defaultDate);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submitting = useRef(false);
  const [problem, setProblem] = useState<string | null>(null);

  const canSubmit = title.trim().length >= 3 && !isSubmitting;
  const { cancel, leave } = useConfirmDiscard(!!title.trim() || !!description.trim());

  const submit = async () => {
    if (!canSubmit || !subjectCode || submitting.current) return;
    // Trava síncrona: toque duplo durante o sheet das regras não envia duas vezes.
    submitting.current = true;
    setProblem(null);
    try {
      if (!(await ensureGuidelines())) return;
      setIsSubmitting(true);
      const result = await shareDeadline({
        subjectCode,
        title,
        type,
        date: date.toISOString(),
        description: description.trim() || undefined,
      });
      if (result.ok) {
        posthog.capture('deadline_shared');
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        leave();
        return;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setProblem(moderationMessage(t, result.moderation));
    } catch (error) {
      setProblem(communityErrorMessage(t, error));
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView
      className="flex-1 bg-background"
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen
        options={{
          title: t('shareDeadline.title'),
          headerLeft: () => (
            <Pressable hitSlop={10} onPress={cancel} disabled={isSubmitting}>
              <Text className="text-[17px]">{t('common.cancel')}</Text>
            </Pressable>
          ),
          headerRight: () => (
            <HeaderTextButton
              label={t('shareDeadline.submit')}
              onPress={submit}
              disabled={!canSubmit}
              isLoading={isSubmitting}
            />
          ),
        }}
      />

      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="px-4 pt-4 pb-16"
        keyboardShouldPersistTaps="handled">
        <Text className="px-1 text-[13px] text-muted-foreground">
          {t('shareDeadline.destination', { code: subjectCode })}
        </Text>

        <SegmentedControl<DeadlineType>
          value={type}
          onChange={setType}
          className="mt-3"
          options={[
            { value: 'exam', label: t('calendarItemSheet.types.exam') },
            { value: 'assignment', label: t('calendarItemSheet.types.assignment') },
            { value: 'task', label: t('calendarItemSheet.types.task') },
          ]}
        />

        <View className="mt-4 overflow-hidden rounded-2xl border border-border bg-card">
          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder={t('shareDeadline.titlePlaceholder')}
            placeholderTextColor={colors.grey}
            maxLength={80}
            className="border-b border-border px-4 py-3 text-[17px] font-medium text-foreground"
          />
          <View className="flex-row items-center justify-between border-b border-border py-2 pr-2 pl-4">
            <Text className="text-[15px]">{t('shareDeadline.date')}</Text>
            <DatePicker
              locale={getDateLocale()}
              mode="datetime"
              value={date}
              minuteInterval={5}
              onChange={(_event: DateTimePickerEvent, selected?: Date) => {
                if (selected) setDate(selected);
              }}
            />
          </View>
          <TextInput
            value={description}
            onChangeText={setDescription}
            placeholder={t('shareDeadline.descriptionPlaceholder')}
            placeholderTextColor={colors.grey}
            maxLength={500}
            multiline
            textAlignVertical="top"
            className="min-h-24 px-4 py-3 text-[15px] leading-5 text-foreground"
          />
        </View>

        {problem ? (
          <View className="mt-4 rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-3">
            <Text className="text-[15px] font-medium text-destructive">
              {t('shareDeadline.notShared')}
            </Text>
            <Text className="mt-0.5 text-[15px] leading-5">{problem}</Text>
          </View>
        ) : null}

        <Text className="mt-4 px-1 text-[13px] leading-[18px] text-muted-foreground">
          {t('shareDeadline.hint')}
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};
