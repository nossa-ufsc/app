/** Tira o item de onde está e encaixa em `to`; os outros deslizam. Roda também na thread de UI. */
export const moveItem = <T>(items: readonly T[], item: T, to: number): T[] => {
  'worklet';
  const next = items.filter((other) => other !== item);
  next.splice(to, 0, item);
  return next;
};
