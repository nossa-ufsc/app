import { HStack, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  padding,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { ScheduleWidgetProps } from './types';

const ScheduleWidget = (props: ScheduleWidgetProps, environment: WidgetEnvironment) => {
  'widget';

  // Tudo precisa ficar dentro da função: o layout roda isolado na extensão.
  const dark = environment.colorScheme === 'dark';
  const brand = dark ? '#7DB0F2' : '#0A4FA0';
  const background = dark ? '#1C1C1E' : '#FFFFFF';
  const secondary = { type: 'hierarchical', style: 'secondary' } as const;

  const now = environment.date ?? new Date();
  const minutes = now.getHours() * 60 + now.getMinutes();
  const toMinutes = (time: string) => {
    const [h, m] = time.split(':').map(Number);
    return h * 60 + m;
  };

  const pad = (n: number) => String(n).padStart(2, '0');
  const dateKey = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const classDays = props.classDays;
  const classDay =
    !classDays ||
    (dateKey >= classDays.start &&
      dateKey <= classDays.end &&
      !(classDays.skip ?? []).includes(dateKey));
  const today = classDay ? (props.week?.[now.getDay()] ?? []) : [];
  const upcoming = today.filter((c) => toMinutes(c.end) > minutes);
  const isNow = (start: string) => toMinutes(start) <= minutes;
  const weekday = props.labels?.weekdays?.[now.getDay()] ?? '';

  const emptyMessage = !props.hasSubjects
    ? props.labels?.noSubjects
    : today.length === 0
      ? props.labels?.noClassesToday
      : props.labels?.doneForToday;

  const family = environment.widgetFamily ?? 'systemMedium';

  if (family === 'accessoryInline') {
    const next = upcoming[0];
    return (
      <Text modifiers={[widgetURL('nossa-ufsc://')]}>
        {next ? `${next.start} ${next.name}` : (emptyMessage ?? '')}
      </Text>
    );
  }

  if (family === 'accessoryRectangular') {
    const next = upcoming[0];
    return (
      <VStack alignment="leading" spacing={1} modifiers={[widgetURL('nossa-ufsc://')]}>
        {next ? (
          <>
            <Text modifiers={[font({ textStyle: 'headline' }), lineLimit(1)]}>{next.name}</Text>
            <Text modifiers={[font({ textStyle: 'caption' }), lineLimit(1)]}>
              {`${next.start}–${next.end}`}
            </Text>
            <Text modifiers={[font({ textStyle: 'caption' }), lineLimit(1)]}>{next.place}</Text>
          </>
        ) : (
          <Text modifiers={[font({ textStyle: 'caption' })]}>{emptyMessage ?? ''}</Text>
        )}
      </VStack>
    );
  }

  const limit = family === 'systemSmall' ? 2 : 3;
  const visible = upcoming.slice(0, limit);

  const classRows = (
    <VStack alignment="leading" spacing={8}>
      {visible.length === 0 ? (
        <Text modifiers={[font({ size: 14 }), foregroundStyle(secondary)]}>
          {emptyMessage ?? ''}
        </Text>
      ) : (
        visible.map((item) => (
          <VStack key={`${item.code}-${item.start}`} alignment="leading" spacing={1}>
            <Text modifiers={[font({ size: 14, weight: 'semibold' }), lineLimit(1)]}>
              {item.name}
            </Text>
            <Text
              modifiers={[
                font({ size: 12 }),
                foregroundStyle(isNow(item.start) ? brand : secondary),
                lineLimit(1),
              ]}>
              {isNow(item.start)
                ? `${props.labels?.now ?? ''} · ${item.place}`
                : `${item.start}–${item.end} · ${item.place}`}
            </Text>
          </VStack>
        ))
      )}
    </VStack>
  );

  if (family === 'systemSmall') {
    return (
      <VStack
        alignment="leading"
        spacing={8}
        modifiers={[
          frame({ maxWidth: 10000, maxHeight: 10000, alignment: 'topLeading' }),
          containerBackground(background, 'widget'),
          widgetURL('nossa-ufsc://'),
        ]}>
        <Text modifiers={[font({ size: 13, weight: 'semibold' }), foregroundStyle(brand)]}>
          {`${weekday} ${now.getDate()}`}
        </Text>
        {classRows}
        <Spacer />
      </VStack>
    );
  }

  return (
    <HStack
      alignment="top"
      spacing={16}
      modifiers={[
        frame({ maxWidth: 10000, maxHeight: 10000, alignment: 'topLeading' }),
        containerBackground(background, 'widget'),
        widgetURL('nossa-ufsc://'),
      ]}>
      <VStack alignment="leading" spacing={0} modifiers={[frame({ width: 52 })]}>
        <Text modifiers={[font({ size: 13, weight: 'semibold' }), foregroundStyle(brand)]}>
          {weekday}
        </Text>
        <Text modifiers={[font({ size: 34, weight: 'semibold' })]}>{`${now.getDate()}`}</Text>
      </VStack>
      <VStack alignment="leading" spacing={0} modifiers={[padding({ top: 2 })]}>
        {classRows}
        <Spacer />
      </VStack>
      <Spacer />
    </HStack>
  );
};

export default createWidget<ScheduleWidgetProps>('CalendarWidget', ScheduleWidget, {
  week: [[], [], [], [], [], [], []],
  hasSubjects: false,
  labels: {
    weekdays: ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'],
    noClassesToday: 'Sem aulas hoje',
    doneForToday: 'Aulas de hoje encerradas',
    noSubjects: 'Abra o app para carregar suas aulas',
    now: 'Agora',
  },
});
