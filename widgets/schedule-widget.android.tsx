import { Column, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import {
  background,
  fillMaxSize,
  fillMaxWidth,
  height,
  padding,
  width,
} from '@expo/ui/jetpack-compose/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { ScheduleWidgetProps } from './types';

const ScheduleWidget = (props: ScheduleWidgetProps, environment: WidgetEnvironment) => {
  'widget';

  // Roda isolado no runtime do widget: nada de fora da função pode ser usado.
  // O sistema redesenha a cada 30 min (updatePeriodMillis), então a hora é lida aqui.
  const dark = environment.colorScheme === 'dark';
  const brand = dark ? '#7DB0F2' : '#0A4FA0';
  const surface = dark ? '#1C1C1E' : '#FFFFFF';
  const primary = dark ? '#F2F2F7' : '#111111';
  const secondary = dark ? '#A1A1A8' : '#6B6B70';

  const now = new Date();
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
  const upcoming = today.filter((c) => toMinutes(c.end) > minutes).slice(0, 3);
  const weekday = props.labels?.weekdays?.[now.getDay()] ?? '';
  const emptyMessage = !props.hasSubjects
    ? props.labels?.noSubjects
    : today.length === 0
      ? props.labels?.noClassesToday
      : props.labels?.doneForToday;

  return (
    <Row modifiers={[fillMaxSize(), background(surface), padding(16, 14, 16, 14)]}>
      <Column modifiers={[width(52)]}>
        <Text color={brand} style={{ fontSize: 13, fontWeight: '600' }}>
          {weekday}
        </Text>
        <Text color={primary} style={{ fontSize: 30, fontWeight: '600' }}>
          {`${now.getDate()}`}
        </Text>
      </Column>
      <Column modifiers={[fillMaxWidth()]}>
        {upcoming.length === 0 ? (
          <Text color={secondary} style={{ fontSize: 14 }}>
            {emptyMessage ?? ''}
          </Text>
        ) : (
          upcoming.map((item, index) => {
            const current = toMinutes(item.start) <= minutes;
            return (
              <Column key={`${item.code}-${item.start}`}>
                {index > 0 ? <Spacer modifiers={[height(8)]} /> : null}
                <Text
                  color={primary}
                  maxLines={1}
                  overflow="ellipsis"
                  style={{ fontSize: 14, fontWeight: '600' }}>
                  {item.name}
                </Text>
                <Text
                  color={current ? brand : secondary}
                  maxLines={1}
                  overflow="ellipsis"
                  style={{ fontSize: 12 }}>
                  {current
                    ? `${props.labels?.now ?? ''} · ${item.place}`
                    : `${item.start}–${item.end} · ${item.place}`}
                </Text>
              </Column>
            );
          })
        )}
      </Column>
    </Row>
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
