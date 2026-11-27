/** Semana de segunda a domingo: domingo (0) vira 7 tanto em hoje quanto no índice. */
export const getDateFromDayIndex = (dayIndex: number) => {
  const today = new Date();
  const currentDay = today.getDate();
  const currentWeekDay = today.getDay();

  const adjustedCurrentWeekDay = currentWeekDay === 0 ? 7 : currentWeekDay;
  const adjustedDayIndex = dayIndex === 0 ? 7 : dayIndex;
  const diff = adjustedDayIndex - adjustedCurrentWeekDay;

  const targetDate = new Date(today);
  targetDate.setDate(currentDay + diff);
  return targetDate;
};
