import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import * as React from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Button } from '@/ui/button';
import { Text } from '@/ui/text';
import { cn } from '@/utils/cn';
import { getDateLocale } from '@/utils/i18n/get-date-locale';

export function DatePicker(
  props: React.ComponentProps<typeof DateTimePicker> & {
    mode: 'date' | 'time' | 'datetime';
  } & {
    materialDateClassName?: string;
    materialDateLabel?: string;
    materialDateLabelClassName?: string;
    materialTimeClassName?: string;
    materialTimeLabel?: string;
    materialTimeLabelClassName?: string;
  }
) {
  const { t } = useTranslation();
  // `locale` só existe nas props do iOS; no Android vale o idioma do app.
  const locale =
    ('locale' in props && typeof props.locale === 'string' && props.locale) || getDateLocale();

  const show = (currentMode: 'time' | 'date') => () => {
    DateTimePickerAndroid.open({
      value: props.value,
      // Fechar o diálogo também chama onChange ('dismissed'); só repassa a escolha.
      onChange: (event, date) => {
        if (event.type === 'set') props.onChange?.(event, date);
      },
      mode: currentMode,
      minimumDate: props.minimumDate,
      maximumDate: props.maximumDate,
    });
  };

  return (
    <View className="flex-row gap-2.5">
      {props.mode.includes('date') && (
        <View className={cn('relative pt-1.5', props.materialDateClassName)}>
          <Button
            variant="plain"
            androidRootClassName="rounded-none"
            onPress={show('date')}
            className="rounded-sm border border-foreground/30 px-2.5 py-3 active:opacity-80">
            <Text className="py-px text-sm">
              {new Intl.DateTimeFormat(locale, {
                dateStyle: 'medium',
              }).format(props.value)}
            </Text>
          </Button>
          <View
            className={cn('absolute top-0 left-2 bg-card px-1', props.materialDateLabelClassName)}>
            <Text variant="caption2" className="text-[10px] opacity-60">
              {props.materialDateLabel ?? t('common.date')}
            </Text>
          </View>
        </View>
      )}
      {props.mode.includes('time') && (
        <View className={cn('relative pt-1.5', props.materialTimeClassName)}>
          <Button
            variant="plain"
            androidRootClassName="rounded-none"
            onPress={show('time')}
            className="rounded-sm border border-foreground/30 px-2.5 py-3 active:opacity-80">
            <Text className="py-px text-sm">
              {new Intl.DateTimeFormat(locale, {
                timeStyle: 'short',
              }).format(props.value)}
            </Text>
          </Button>
          <View
            className={cn('absolute top-0 left-2 bg-card px-1', props.materialTimeLabelClassName)}>
            <Text variant="caption2" className="text-[10px] opacity-60">
              {props.materialTimeLabel ?? t('common.time')}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}
