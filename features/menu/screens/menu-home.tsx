import { Container } from '@/ui/container';
import { WeekDaySelector } from '@/features/home/components/week-day-selector';
import { View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';
import { useMenuStore } from '../hooks/use-menu-store';
import { useMenu } from '../hooks/use-menu';
import { defaultMeal, hasImageMenu } from '../utils/menu';
import { isRestaurantClosed } from '../utils/restaurants';
import { useMenuRestaurant } from '../hooks/use-menu-restaurant';
import { MenuDisplay } from '../components/menu-display';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import * as Haptics from 'expo-haptics';

export const MenuHome = () => {
  const { selectedDay, setSelectedDay, setSelectedMeal, syncToday } = useMenuStore();
  const { data: menu, isLoading, error, refetch } = useMenu();
  const { selected } = useMenuRestaurant();
  const hideDays =
    (!!menu && hasImageMenu(menu)) || (!isLoading && isRestaurantClosed(selected, menu));

  useFocusEffect(
    useCallback(() => {
      setSelectedMeal(defaultMeal());
      syncToday();
      refetch();
    }, [refetch, setSelectedMeal, syncToday])
  );

  const swipeGesture = Gesture.Pan()
    .activeOffsetX([-20, 20])
    .onEnd((event) => {
      if (Math.abs(event.velocityX) < 500) return;

      if (event.velocityX > 0) {
        const newDay = selectedDay === 0 ? 6 : selectedDay - 1;
        runOnJS(setSelectedDay)(newDay);
        runOnJS(Haptics.selectionAsync)();
      } else {
        const newDay = selectedDay === 6 ? 0 : selectedDay + 1;
        runOnJS(setSelectedDay)(newDay);
        runOnJS(Haptics.selectionAsync)();
      }
    });

  return (
    <Container>
      <GestureDetector gesture={swipeGesture}>
        <View className="flex-1">
          {/* Cardápio em imagem já mostra a semana inteira; RU fechado não tem dias. */}
          {hideDays ? null : (
            <WeekDaySelector
              className="mt-4"
              showDots={false}
              selectedDay={selectedDay}
              onSelectDay={(day) => {
                Haptics.selectionAsync();
                setSelectedDay(day);
              }}
            />
          )}

          <MenuDisplay menu={menu} isLoading={isLoading} error={error} />
        </View>
      </GestureDetector>
    </Container>
  );
};
