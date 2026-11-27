import { useEffect, useState } from 'react';
import { Platform, Pressable } from 'react-native';
import DateTimePicker, {
  DateTimePickerAndroid,
  DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { Text } from '@/ui/text';
import { minutesToTime } from '@/utils/time-mapping';
import { useColorScheme } from '@/utils/use-color-scheme';
import { getDateLocale } from '@/utils/i18n/get-date-locale';

const timeStringToDate = (time: string): Date => {
  const [hours, minutes] = time.split(':').map(Number);
  const date = new Date();
  date.setHours(hours || 0, minutes || 0, 0, 0);
  return date;
};

const dateToTimeString = (date: Date): string =>
  minutesToTime(date.getHours() * 60 + date.getMinutes());

/**
 * Horário "HH:MM". No iOS é o seletor compacto nativo (o mesmo do Calendário);
 * no Android, um botão que abre o diálogo do sistema. A interface fica sempre em
 * string; a conversão para Date é detalhe interno.
 */
export const TimeField = ({
  value,
  minimumTime,
  onChange,
}: {
  value: string;
  minimumTime?: string;
  onChange: (time: string) => void;
}) => {
  const { colorScheme } = useColorScheme();
  const date = timeStringToDate(value);
  const minimumDate = minimumTime ? timeStringToDate(minimumTime) : undefined;

  // Se quem usa recusar o horário, o seletor compacto do iOS seguiria mostrando o valor
  // recusado: remonta com o valor de verdade.
  const [picked, setPicked] = useState<string | null>(null);
  const [pickerKey, setPickerKey] = useState(0);
  useEffect(() => {
    if (picked === null) return;
    if (picked !== value) setPickerKey((key) => key + 1);
    setPicked(null);
  }, [picked, value]);

  const handleChange = (event: DateTimePickerEvent, selected?: Date) => {
    if (event.type !== 'set' || !selected) return;
    const time = dateToTimeString(selected);
    if (time === value) return;
    setPicked(time);
    onChange(time);
  };

  if (Platform.OS === 'ios') {
    return (
      <DateTimePicker
        key={pickerKey}
        value={date}
        mode="time"
        display="compact"
        locale={getDateLocale()}
        themeVariant={colorScheme}
        minimumDate={minimumDate}
        onChange={handleChange}
      />
    );
  }

  return (
    <Pressable
      onPress={() =>
        DateTimePickerAndroid.open({
          value: date,
          mode: 'time',
          is24Hour: true,
          minimumDate,
          onChange: handleChange,
        })
      }
      className="bg-foreground/5 rounded-lg px-3 py-1.5 active:opacity-60">
      <Text className="text-[17px]" style={{ fontVariant: ['tabular-nums'] }}>
        {value}
      </Text>
    </Pressable>
  );
};
