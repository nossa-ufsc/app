import { HStack, Spacer, Text, VStack } from '@expo/ui/swift-ui';
import {
  containerBackground,
  font,
  foregroundStyle,
  frame,
  lineLimit,
  widgetURL,
} from '@expo/ui/swift-ui/modifiers';
import { createWidget, type WidgetEnvironment } from 'expo-widgets';

import type { MenuWidgetProps, WidgetMeal } from './types';

const MenuWidget = (props: MenuWidgetProps, environment: WidgetEnvironment) => {
  'widget';

  // Roda isolado na extensão: tudo o que o layout usa fica dentro desta função.
  const dark = environment.colorScheme === 'dark';
  const brand = dark ? '#7DB0F2' : '#0A4FA0';
  const background = dark ? '#1C1C1E' : '#FFFFFF';
  const secondary = { type: 'hierarchical', style: 'secondary' } as const;
  const tertiary = { type: 'hierarchical', style: 'tertiary' } as const;
  const labels = props.labels;

  const now = environment.date ?? new Date();
  const minutes = now.getHours() * 60 + now.getMinutes();
  const pad = (n: number) => String(n).padStart(2, '0');
  const keyFor = (offset: number) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };
  const dayAt = (offset: number) => (props.days ?? []).find((d) => d.date === keyFor(offset));
  const tomorrow = (meal: string) => `${meal} · ${labels?.tomorrow ?? ''}`;

  // A refeição de agora e a seguinte: almoço até 14:30, jantar até 20:00.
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

  const small = environment.widgetFamily === 'systemSmall';
  const fallback = props.restaurant ? labels?.noMenu : labels?.chooseRestaurant;

  const mealBlock = (slot: { title: string; meal?: WidgetMeal }, current: boolean) => {
    const meal = slot.meal;
    const main = meal?.main ?? meal?.vegetarian;
    return (
      <VStack alignment="leading" spacing={4}>
        <Text
          modifiers={[
            font({ size: 13, weight: 'medium' }),
            foregroundStyle(current ? brand : secondary),
            lineLimit(1),
          ]}>
          {slot.title}
        </Text>
        {main ? (
          <>
            <Text
              modifiers={[
                font(current ? { size: 17, weight: 'semibold' } : { size: 15, weight: 'medium' }),
                lineLimit(small ? 3 : 2),
              ]}>
              {main}
            </Text>
            {meal?.side ? (
              <Text modifiers={[font({ size: 13 }), foregroundStyle(secondary), lineLimit(2)]}>
                {meal.side}
              </Text>
            ) : null}
            {!small && meal?.main && meal?.vegetarian ? (
              <Text modifiers={[font({ size: 13 }), foregroundStyle(secondary), lineLimit(1)]}>
                {`${labels?.vegetarian ?? ''}: ${meal.vegetarian}`}
              </Text>
            ) : null}
          </>
        ) : (
          <Text modifiers={[font({ size: 13 }), foregroundStyle(secondary)]}>{fallback ?? ''}</Text>
        )}
      </VStack>
    );
  };

  const fill = frame({ maxWidth: 10000, alignment: 'topLeading' });

  return (
    <VStack
      alignment="leading"
      spacing={0}
      modifiers={[
        frame({ maxWidth: 10000, maxHeight: 10000, alignment: 'topLeading' }),
        containerBackground(background, 'widget'),
        widgetURL('nossa-ufsc://menu'),
      ]}>
      {small ? (
        mealBlock(slots[0], true)
      ) : (
        <HStack alignment="top" spacing={20}>
          <VStack alignment="leading" modifiers={[fill]}>
            {mealBlock(slots[0], true)}
          </VStack>
          <VStack alignment="leading" modifiers={[fill]}>
            {mealBlock(slots[1], false)}
          </VStack>
        </HStack>
      )}
      <Spacer />
      <Text modifiers={[font({ size: 11 }), foregroundStyle(tertiary), lineLimit(1)]}>
        {props.restaurant || 'RU'}
      </Text>
    </VStack>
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
