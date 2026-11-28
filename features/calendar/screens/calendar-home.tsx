import { useTranslation } from 'react-i18next';
import { Container } from '@/ui/container';
import { useCallback, useMemo, useRef, useState } from 'react';
import { router } from 'expo-router';
import { BottomSheetModal } from '@gorhom/bottom-sheet';
import { useEnvironmentStore } from '@/utils/use-environment-store';
import { Sheet } from '@/ui/bottom-sheet';
import { CalendarDayView } from '../components/calendar-day-view';
import { MonthSelector } from '../components/month-selector';
import { MonthPickerSheet } from '../components/month-picker-sheet';
import { TodayButton } from '../components/today-button';
import { useCalendarStore } from '../hooks/calendar-store';
import { CalendarClassItem, CalendarItem } from '@/types';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';
import { ClassItemSheet } from '../components/class-item-sheet';
import { useCalendarState } from '../hooks/use-calendar-state';
import * as Haptics from 'expo-haptics';
import { Fab } from '@/ui/fab';
import { NoSubjectsCta } from '@/features/subjects/components/no-subjects-cta';
import { Button } from '@/ui/button';
import { View } from 'react-native';

export const CalendarHome = () => {
  const { t } = useTranslation();
  const classSheetRef = useRef<BottomSheetModal>(null);

  const hasSubjects = useEnvironmentStore((state) => !!state.subjects?.length);
  const selectedDay = useCalendarState((state) => state.selectedDay);
  const setSelectedDay = useCalendarState((state) => state.setSelectedDay);
  const isExpanded = useCalendarState((state) => state.isExpanded);
  const setIsExpanded = useCalendarState((state) => state.setIsExpanded);

  const allItems = useCalendarStore((state) => state.items);
  const allClassItems = useCalendarStore((state) => state.classItems);
  const allSavedEvents = useCalendarStore((state) => state.savedEvents);
  const getItemsByDate = useCalendarStore((state) => state.getItemsByDate);
  const getClassItemsByDate = useCalendarStore((state) => state.getClassItemsByDate);
  const getSavedEventsByDate = useCalendarStore((state) => state.getSavedEventsByDate);

  const [selectedClassItem, setSelectedClassItem] = useState<CalendarClassItem | undefined>(
    undefined
  );

  const selectedDayKey = selectedDay.toDateString();
  const items = useMemo(
    () => getItemsByDate(selectedDay),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allItems, selectedDayKey, getItemsByDate]
  );
  const classItems = useMemo(
    () => getClassItemsByDate(selectedDay),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allClassItems, selectedDayKey, getClassItemsByDate]
  );
  const savedEvents = useMemo(
    () => getSavedEventsByDate(selectedDay),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allSavedEvents, selectedDayKey, getSavedEventsByDate]
  );

  const handleAddPress = useCallback(() => {
    router.push({ pathname: '/calendar-item', params: { date: selectedDay.toISOString() } });
  }, [selectedDay]);

  const handlePressItem = useCallback((item: CalendarItem) => {
    router.push({ pathname: '/calendar-item', params: { itemId: item.id } });
  }, []);

  const handlePressClass = useCallback((item: CalendarClassItem) => {
    setSelectedClassItem(item);
    classSheetRef.current?.present();
  }, []);

  const handleDayViewPress = useCallback(() => {
    if (isExpanded) {
      setIsExpanded(false);
    }
  }, [isExpanded, setIsExpanded]);

  const handleSelectDay = useCallback(
    (day: Date) => {
      Haptics.selectionAsync();
      setSelectedDay(day);
    },
    [setSelectedDay]
  );

  const changeDate = useCallback(
    (direction: 'next' | 'prev') => {
      const newDate = new Date(selectedDay);
      if (direction === 'prev') {
        newDate.setDate(newDate.getDate() - 1);
      } else {
        newDate.setDate(newDate.getDate() + 1);
      }
      setSelectedDay(newDate);
    },
    [selectedDay, setSelectedDay]
  );

  const combinedGesture = useMemo(
    () =>
      Gesture.Race(
        Gesture.Pan()
          .activeOffsetX([-25, 25])
          .minDistance(25)
          .enabled(!isExpanded)
          .onEnd((event) => {
            if (Math.abs(event.velocityX) < 400) return;
            if (Math.abs(event.translationX) < Math.abs(event.translationY)) return;
            if (Math.abs(event.translationX) < 40) return;

            if (event.velocityX > 0) {
              runOnJS(changeDate)('prev');
              runOnJS(Haptics.selectionAsync)();
            } else {
              runOnJS(changeDate)('next');
              runOnJS(Haptics.selectionAsync)();
            }
          }),
        Gesture.Tap()
          .enabled(isExpanded)
          .onEnd(() => {
            runOnJS(handleDayViewPress)();
          })
      ),
    [isExpanded, changeDate, handleDayViewPress]
  );

  // Olha o calendário todo, não o dia: senão esconde o seletor de mês num dia vazio.
  if (!hasSubjects && !allSavedEvents.length && !allItems.length) {
    return (
      <Container>
        <NoSubjectsCta />
        <MonthPickerSheet />
      </Container>
    );
  }

  return (
    <Container>
      <MonthSelector selectedDay={selectedDay} onSelectDay={handleSelectDay} />
      <GestureDetector gesture={combinedGesture}>
        <CalendarDayView
          onPressClass={handlePressClass}
          onPressItem={handlePressItem}
          items={items}
          classItems={classItems}
          savedEvents={savedEvents}
          day={selectedDay}
        />
      </GestureDetector>

      {hasSubjects ? <TodayButton /> : null}

      {hasSubjects ? (
        <Fab onPress={handleAddPress} label={t('calendarItemSheet.addLabel')} />
      ) : (
        // Tarefas e provas pedem uma disciplina: sem elas, o atalho é adicioná-las.
        <View className="items-center pb-4">
          <Button variant="plain" onPress={() => router.push('/manage-subjects')}>
            {t('home.addSubjectsCta')}
          </Button>
        </View>
      )}

      <Sheet
        onAnimate={() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)}
        ref={classSheetRef}
        enableDynamicSizing>
        {selectedClassItem && (
          <ClassItemSheet
            onClose={() => {
              classSheetRef.current?.dismiss();
              setSelectedClassItem(undefined);
            }}
            item={selectedClassItem}
          />
        )}
      </Sheet>
      <MonthPickerSheet />
    </Container>
  );
};
