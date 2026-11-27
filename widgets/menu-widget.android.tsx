import { Column, Row, Spacer, Text } from '@expo/ui/jetpack-compose';
import {
  background,
  fillMaxSize,
  height,
  padding,
  width,
} from '@expo/ui/jetpack-compose/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { MenuWidgetProps, WidgetMeal } from './types';

const MenuWidget = (props: MenuWidgetProps, environment: WidgetEnvironment) => {
  'widget';

  // Roda isolado no Glance: tudo o que o layout usa fica dentro desta função.
  // O renderizador do Android não divide largura em colunas, então a próxima
  // refeição vira uma linha discreta abaixo da atual.
  const dark = environment.colorScheme === 'dark';
  const brand = dark ? '#7DB0F2' : '#0A4FA0';
  const surface = dark ? '#1C1C1E' : '#FFFFFF';
  const primary = dark ? '#F2F2F7' : '#111111';
  const secondary = dark ? '#A1A1A8' : '#6B6B70';
  const tertiary = dark ? '#6E6E75' : '#9A9AA0';
  const labels = props.labels;

  const now = new Date();
  const minutes = now.getHours() * 60 + now.getMinutes();
  const pad = (n: number) => String(n).padStart(2, '0');
  const keyFor = (offset: number) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const dayAt = (offset: number) => (props.days ?? []).find((d) => d.date === keyFor(offset));
  const tomorrow = (meal: string) => `${meal} · ${labels?.tomorrow ?? ''}`;

  const slots: { title: string; meal?: WidgetMeal }[] =
    minutes < 14 * 60 + 30
      ? [
          { title: labels?.lunch ?? '', meal: dayAt(0)?.lunch },
          { title: labels?.dinner ?? '', meal: dayAt(0)?.dinner },
        ]
      : minutes < 20 * 60
        ? [
            { title: labels?.dinner ?? '', meal: dayAt(0)?.dinner },
            { title: tomorrow(labels?.lunch ?? ''), meal: dayAt(1)?.lunch },
          ]
        : [
            { title: tomorrow(labels?.lunch ?? ''), meal: dayAt(1)?.lunch },
            { title: tomorrow(labels?.dinner ?? ''), meal: dayAt(1)?.dinner },
          ];

  const current = slots[0];
  const next = slots[1];
  const main = current.meal?.main ?? current.meal?.vegetarian;
  const nextMain = next.meal?.main ?? next.meal?.vegetarian;
  const fallback = props.restaurant ? labels?.noMenu : labels?.chooseRestaurant;

  return (
    <Column modifiers={[fillMaxSize(), background(surface), padding(16, 16, 16, 16)]}>
      <Row>
        <Text color={brand} maxLines={1} style={{ fontSize: 13, fontWeight: '500' }}>
          {current.title}
        </Text>
        <Spacer modifiers={[width(8)]} />
        <Text color={tertiary} maxLines={1} overflow="ellipsis" style={{ fontSize: 13 }}>
          {props.restaurant || 'RU'}
        </Text>
      </Row>
      <Spacer modifiers={[height(4)]} />
      {main ? (
        <Column>
          <Text
            color={primary}
            maxLines={2}
            overflow="ellipsis"
            style={{ fontSize: 17, fontWeight: '600' }}>
            {main}
          </Text>
          {current.meal?.side ? (
            <Text color={secondary} maxLines={1} overflow="ellipsis" style={{ fontSize: 13 }}>
              {current.meal.side}
            </Text>
          ) : null}
        </Column>
      ) : (
        <Text color={secondary} style={{ fontSize: 13 }}>
          {fallback ?? ''}
        </Text>
      )}
      {nextMain ? (
        <Column>
          <Spacer modifiers={[height(12)]} />
          <Text color={secondary} maxLines={1} overflow="ellipsis" style={{ fontSize: 13 }}>
            {`${next.title} · ${nextMain}`}
          </Text>
        </Column>
      ) : null}
    </Column>
  );
};

export default createWidget<MenuWidgetProps>('NossaUfscMenu', MenuWidget, {
  restaurant: '',
  days: [],
  labels: {
    lunch: 'Almoço',
    dinner: 'Jantar',
    tomorrow: 'amanhã',
    vegetarian: 'Vegetariano',
    noMenu: 'Sem cardápio publicado',
    chooseRestaurant: 'Escolha seu RU no app',
  },
});
