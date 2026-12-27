import { Pressable, Text as RNText, View } from 'react-native';

import { useBrand } from '@/theme/brand';
import type { Subject } from '@/types';
import { useSubjectTones } from '@/ui/subject-tones';
import { cn } from '@/utils/cn';
import { getDateLocale } from '@/utils/i18n/get-date-locale';
import { capitalize, placeOf, tabular, type ClassWeekDay } from '../hooks/use-home-today';
import { openSubject } from './home-ui';

/**
 * A semana em colunas: horário de início, código e sala de cada aula, com o fio na cor da
 * matéria. O que já passou fica apagado e o dia de hoje, em azul.
 */
export const ClassWeek = ({
  days,
  subjects,
}: {
  days: ClassWeekDay[];
  /** Matérias que definem a cor de cada fio; sem isso, as da pessoa. */
  subjects?: Subject[];
}) => {
  const brand = useBrand();
  const tones = useSubjectTones(subjects);

  return (
    <View className="flex-row gap-1">
      {days.map(({ date, isToday, classes }) => {
        const weekday = date.toLocaleDateString(getDateLocale(), { weekday: 'long' });
        const short = date.toLocaleDateString(getDateLocale(), { weekday: 'short' });
        return (
          <View key={date.getTime()} className="flex-1 gap-3">
            <RNText
              accessibilityLabel={weekday}
              numberOfLines={1}
              className={cn(
                'text-[13px] leading-4',
                isToday ? 'font-semibold' : 'text-muted-foreground'
              )}
              style={isToday ? { color: brand.ink } : undefined}>
              {capitalize(short.replace('.', ''))}
            </RNText>
            {classes.map(({ slot, past }) => {
              const place = placeOf(slot);
              return (
                <Pressable
                  key={`${slot.subject.id}-${slot.time.startTime}`}
                  onPress={() => openSubject(slot.subject.id)}
                  accessibilityRole="button"
                  accessibilityLabel={[
                    weekday,
                    `${slot.time.startTime}–${slot.time.endTime}`,
                    slot.subject.name,
                    place,
                  ]
                    .filter(Boolean)
                    .join(', ')}
                  className="flex-row gap-1.5 active:opacity-60"
                  style={{ opacity: past ? 0.4 : 1 }}>
                  <View
                    className="my-px w-0.5 rounded-full"
                    style={{ backgroundColor: tones(slot.subject.id).ink }}
                  />
                  <View className="flex-1">
                    <RNText className="text-[11px] leading-[14px] text-foreground" style={tabular}>
                      {slot.time.startTime}
                    </RNText>
                    <RNText
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.75}
                      className="text-[11px] leading-[14px] font-semibold text-foreground">
                      {slot.subject.code}
                    </RNText>
                    {place ? (
                      <RNText
                        numberOfLines={2}
                        className="text-[11px] leading-[14px] text-muted-foreground">
                        {place}
                      </RNText>
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        );
      })}
    </View>
  );
};
