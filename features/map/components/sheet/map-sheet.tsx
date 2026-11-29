import type { LayoutRectangle } from 'react-native';

import type { SheetView } from '../../hooks/use-sheet-view';
import { FloatingSheet } from './floating-sheet';
import { SheetCard, SheetPeek, hasPeek, type SheetActions } from './sheet-content';

/** Card de baixo do mapa: liga o `SheetView` ao `FloatingSheet` (aberto ou só o resumo). */
export const MapSheet = ({
  view,
  contentKey,
  collapsed,
  onCollapsedChange,
  actions,
  maxHeight,
  onFrame,
}: {
  view: SheetView;
  /** Muda quando o conteúdo do card é outro (lugar, rota, filtro…). */
  contentKey: string;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  actions: SheetActions;
  maxHeight: number | undefined;
  onFrame: (frame: LayoutRectangle) => void;
}) => {
  const peekable = hasPeek(view);
  const peeking = collapsed && peekable;
  return (
    <FloatingSheet
      contentKey={`${contentKey}|${peeking ? 'peek' : 'full'}`}
      collapsible={peekable}
      collapsed={collapsed}
      onCollapsedChange={onCollapsedChange}
      maxHeight={maxHeight}
      onFrame={onFrame}>
      {peeking ? (
        <SheetPeek view={view} actions={actions} />
      ) : (
        <SheetCard view={view} collapsed={collapsed} actions={actions} />
      )}
    </FloatingSheet>
  );
};
